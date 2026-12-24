// In-memory Sequelize-compatible mock for AI Studio runtime (no native sqlite3/pg required)
const { DataTypes, Op } = require('sequelize');

function resolveDefault(def) {
  if (typeof def === 'function') return def();
  if (def && def.key === 'NOW') return new Date();
  return def;
}

function matchesCondition(value, condition) {
  if (condition && typeof condition === 'object' && !(condition instanceof Date) && !Array.isArray(condition)) {
    const syms = Object.getOwnPropertySymbols(condition);
    if (syms.length > 0) {
      for (const sym of syms) {
        const expected = condition[sym];
        if (sym === Op.ne && value === expected) return false;
        if (sym === Op.eq && value !== expected) return false;
        if (sym === Op.lt && !(value < expected)) return false;
        if (sym === Op.lte && !(value <= expected)) return false;
        if (sym === Op.gt && !(value > expected)) return false;
        if (sym === Op.gte && !(value >= expected)) return false;
        if (sym === Op.in && (!Array.isArray(expected) || !expected.includes(value))) return false;
        if (sym === Op.notIn && Array.isArray(expected) && expected.includes(value)) return false;
      }
      return true;
    }
  }
  if (Array.isArray(condition)) {
    return condition.includes(value);
  }
  return value === condition;
}

function matchesWhere(record, where) {
  if (!where || typeof where !== 'object') return true;
  for (const sym of Object.getOwnPropertySymbols(where)) {
    if (sym === Op.or) {
      const list = where[sym];
      if (Array.isArray(list) && !list.some((cond) => matchesWhere(record, cond))) {
        return false;
      }
    } else if (sym === Op.and) {
      const list = where[sym];
      if (Array.isArray(list) && !list.every((cond) => matchesWhere(record, cond))) {
        return false;
      }
    }
  }
  for (const [key, expected] of Object.entries(where)) {
    if (!matchesCondition(record[key], expected)) return false;
  }
  return true;
}

function applyOrder(rows, order) {
  if (!Array.isArray(order) || order.length === 0) return rows;
  const sorted = [...rows];
  sorted.sort((a, b) => {
    for (const item of order) {
      const [field, dirRaw] = Array.isArray(item) ? item : [item, 'ASC'];
      const dir = String(dirRaw || 'ASC').toUpperCase() === 'DESC' ? -1 : 1;
      const av = a[field];
      const bv = b[field];
      if (av === bv) continue;
      if (av == null) return -1 * dir;
      if (bv == null) return 1 * dir;
      return (av > bv ? 1 : -1) * dir;
    }
    return 0;
  });
  return sorted;
}

function applyAttributes(row, attributes) {
  if (!Array.isArray(attributes)) return row;
  const projected = {};
  for (const attr of attributes) {
    projected[attr] = row[attr];
  }
  return projected;
}

function applyUpdatesToRecord(record, updates, timestamps) {
  for (const [key, value] of Object.entries(updates || {})) {
    if (value && typeof value === 'object' && value.__isMockLiteral) {
      const expr = String(value.val || '');
      const incMatch = expr.match(/["'`]?([a-zA-Z0-9_]+)["'`]?\s*\+\s*(\d+)/);
      if (incMatch) {
        const col = incMatch[1];
        const delta = Number(incMatch[2]);
        record[key] = (Number(record[col]) || 0) + delta;
        continue;
      }
    }
    record[key] = value;
  }
  if (timestamps) {
    record.updatedAt = new Date();
  }
}

function createMockDatabase() {
  const tables = new Map();

  const db = {
    DataTypes,
    Op,
    authenticate: async () => true,
    sync: async () => db,
    close: async () => undefined,
    query: async () => [[], {}],
    literal: (val) => ({ __isMockLiteral: true, val }),
    define(name, schema = {}, options = {}) {
      const tableName = options.tableName || name;
      const timestamps = options.timestamps !== false;
      if (!tables.has(tableName)) {
        tables.set(tableName, { rows: [], nextId: 1 });
      }
      const table = tables.get(tableName);

      function detectPrimaryKey() {
        for (const [col, def] of Object.entries(schema)) {
          if (def && def.primaryKey) return col;
        }
        return 'id';
      }

      const primaryKey = detectPrimaryKey();

      function wrapInstance(record) {
        const instance = {
          get(field) {
            return field ? record[field] : { ...record };
          },
          toJSON() {
            return { ...record };
          },
          async update(updates) {
            applyUpdatesToRecord(record, updates, timestamps);
            Object.assign(instance, record);
            return instance;
          },
          async save() {
            for (const key of Object.keys(instance)) {
              if (typeof instance[key] !== 'function' && key !== 'dataValues') {
                record[key] = instance[key];
              }
            }
            if (timestamps) {
              record.updatedAt = new Date();
              instance.updatedAt = record.updatedAt;
            }
            return instance;
          },
          async reload() {
            Object.assign(instance, record);
            return instance;
          },
          async destroy() {
            const idx = table.rows.indexOf(record);
            if (idx !== -1) table.rows.splice(idx, 1);
            return 1;
          }
        };
        Object.assign(instance, record);
        Object.defineProperty(instance, 'dataValues', {
          enumerable: false,
          get() {
            return record;
          }
        });
        return instance;
      }

      function buildRecord(values = {}) {
        const record = {};
        const now = new Date();
        for (const [col, def] of Object.entries(schema)) {
          if (Object.prototype.hasOwnProperty.call(values, col) && values[col] !== undefined) {
            record[col] = values[col];
          } else if (def && def.autoIncrement) {
            record[col] = table.nextId++;
          } else if (def && def.defaultValue !== undefined) {
            record[col] = resolveDefault(def.defaultValue);
          } else {
            record[col] = null;
          }
        }
        for (const [k, v] of Object.entries(values)) {
          if (!Object.prototype.hasOwnProperty.call(record, k)) {
            record[k] = v;
          }
        }
        if (record[primaryKey] === undefined) {
          record[primaryKey] = table.nextId++;
        } else if (typeof record[primaryKey] === 'number' && record[primaryKey] >= table.nextId) {
          table.nextId = record[primaryKey] + 1;
        }
        if (timestamps) {
          if (!record.createdAt) record.createdAt = now;
          if (!record.updatedAt) record.updatedAt = now;
        }
        return record;
      }

      const Model = {
        tableName,
        name,
        async sync() {
          return Model;
        },
        async count(opts = {}) {
          return table.rows.filter((r) => matchesWhere(r, opts.where)).length;
        },
        async create(values = {}) {
          const record = buildRecord(values);
          table.rows.push(record);
          return wrapInstance(record);
        },
        async bulkCreate(list = []) {
          const created = [];
          for (const item of list) {
            created.push(await Model.create(item));
          }
          return created;
        },
        async findAll(opts = {}) {
          let rows = table.rows.filter((r) => matchesWhere(r, opts.where));
          rows = applyOrder(rows, opts.order);
          if (typeof opts.offset === 'number') rows = rows.slice(opts.offset);
          if (typeof opts.limit === 'number') rows = rows.slice(0, opts.limit);
          if (opts.raw) {
            return rows.map((r) => applyAttributes({ ...r }, opts.attributes));
          }
          return rows.map((r) => wrapInstance(r));
        },
        async findOne(opts = {}) {
          const rows = await Model.findAll({ ...opts, limit: 1 });
          return rows.length ? rows[0] : null;
        },
        async findByPk(pk, opts = {}) {
          const found = table.rows.find((r) => r[primaryKey] === pk);
          if (!found) return null;
          return opts.raw ? { ...found } : wrapInstance(found);
        },
        async findOrCreate({ where = {}, defaults = {} } = {}) {
          const existing = await Model.findOne({ where });
          if (existing) return [existing, false];
          const created = await Model.create({ ...where, ...defaults });
          return [created, true];
        },
        async upsert(values = {}) {
          const pkVal = values[primaryKey];
          if (pkVal !== undefined) {
            const existing = table.rows.find((r) => r[primaryKey] === pkVal);
            if (existing) {
              applyUpdatesToRecord(existing, values, timestamps);
              return [wrapInstance(existing), false];
            }
          }
          const created = await Model.create(values);
          return [created, true];
        },
        async update(updates = {}, opts = {}) {
          let affected = 0;
          for (const record of table.rows) {
            if (matchesWhere(record, opts.where)) {
              applyUpdatesToRecord(record, updates, timestamps);
              affected++;
            }
          }
          return [affected];
        },
        async destroy(opts = {}) {
          if (opts.truncate || !opts.where || Object.keys(opts.where).length === 0) {
            const count = table.rows.length;
            table.rows.length = 0;
            table.nextId = 1;
            return count;
          }
          const before = table.rows.length;
          table.rows = table.rows.filter((r) => !matchesWhere(r, opts.where));
          return before - table.rows.length;
        }
      };

      return Model;
    }
  };

  return db;
}

module.exports = { createMockDatabase };
