import { createHash, timingSafeEqual } from 'node:crypto';
import { initializeFirestore } from 'firebase-admin/firestore';
import pg from 'pg';
import { parse } from 'pg-connection-string';
import { getFirebaseAdminApp } from './firebase/admin.js';

const acceptedKey = Buffer.from('0dbbe74de014a4902696ccbe97841b71df8f76dfc6862bbda0e507fcca0be95c', 'hex');
const tables = {
  users: 'id serial PRIMARY KEY, name text UNIQUE, role text, salt text, hash text',
  tokens: 'token text PRIMARY KEY, user_id integer, expires bigint',
  devices: 'id integer PRIMARY KEY, name text, kind text, rate integer, archived integer NOT NULL DEFAULT 0',
  requests: "id serial PRIMARY KEY, device_id integer, customer text, minutes integer, status text DEFAULT 'pending', created bigint",
  sessions: 'id serial PRIMARY KEY, device_id integer, customer text, start bigint, "end" bigint, stopped bigint, rate integer, approved_by integer, paid integer DEFAULT 0, paid_amount double precision NOT NULL DEFAULT 0',
  agents: 'device_id integer PRIMARY KEY, key_hash text NOT NULL, last_seen bigint, state text, version text, session_id bigint, session_end bigint',
  audit: 'id serial PRIMARY KEY, time bigint, actor text, action text',
  login_attempts: 'identity text PRIMARY KEY, attempts integer, window_start bigint',
  assistant_actions: 'id text PRIMARY KEY, user_id integer, action text, payload text, expires bigint, consumed integer DEFAULT 0',
};
const serialTables = ['users', 'requests', 'sessions', 'audit'];

export function authorizeMigration(req) {
  const secret = req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  return Boolean(secret && timingSafeEqual(createHash('sha256').update(secret).digest(), acceptedKey));
}

function normalize(table, row) {
  if (table === 'devices') return { archived: 0, ...row };
  if (table === 'sessions') {
    const paidAmount = row.paid === 1 ? (row.end - row.start) / 3600000 * row.rate : 0;
    return { stopped: null, paid: 0, paid_amount: paidAmount, ...row };
  }
  if (table === 'requests') return { status: 'pending', ...row };
  return row;
}

export async function migrateDatabase(transfer) {
  const url = process.env.POSTGRES_URL;
  if (!url) return { error: 'SUPABASE_POSTGRES_URL_MISSING' };
  const config = parse(url);
  if (!/\.(?:supabase\.com|supabase\.co)$/.test(config.host)) return { error: 'SUPABASE_HOST_UNEXPECTED' };
  let phase = 'firestore_initialization';
  let target;
  try {
  const source = initializeFirestore(getFirebaseAdminApp(), { preferRest: true }, process.env.FIREBASE_DATABASE_ID || '(default)');
  const root = source.collection('nexus_zone').doc('gaming-zone');
  phase = 'supabase_connection';
  target = new pg.Client({ ...config, ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 6000, statement_timeout: 12000 });
  await target.connect();
    phase = 'supabase_schema_check';
    const { rows: [destination] } = await target.query("SELECT to_regnamespace('nexus_zone') IS NOT NULL AS initialized");
    phase = 'firestore_owner_check';
    const owner = await root.collection('users').where('role', '==', 'owner').select('id').limit(1).get();
    if (owner.empty) return { error: 'SOURCE_OWNER_MISSING' };
    if (!transfer) return { sourceOwnerFound: true, targetInitialized: destination.initialized };
    if (destination.initialized) throw new Error('Target schema already exists');

    const snapshot = await source.runTransaction(async tx => {
      const result = {};
      for (const table of Object.keys(tables)) {
        result[table] = (await tx.get(root.collection(table))).docs.map(doc => normalize(table, doc.data()));
      }
      result.counters = (await tx.get(root.collection('_meta').doc('counters'))).data() || {};
      return result;
    }, { readOnly: true });
    if (!snapshot.users.some(user => user.role === 'owner') || !snapshot.devices.length) {
      throw new Error('Source data incomplete');
    }

    await target.query('BEGIN');
    try {
      await target.query('SELECT pg_advisory_xact_lock(72702219)');
      await target.query('CREATE SCHEMA nexus_zone');
      await target.query('REVOKE ALL ON SCHEMA nexus_zone FROM PUBLIC');
      const counts = {};
      for (const [table, definition] of Object.entries(tables)) {
        const name = 'nexus_zone.' + table;
        await target.query('CREATE TABLE ' + name + ' (' + definition + ')');
        await target.query('ALTER TABLE ' + name + ' ENABLE ROW LEVEL SECURITY');
        const rows = snapshot[table];
        const { rows: [verification] } = await target.query(
          'WITH source AS (SELECT * FROM jsonb_populate_recordset(NULL::' + name + ', $1::jsonb)), ' +
          'inserted AS (INSERT INTO ' + name + ' SELECT * FROM source RETURNING *) ' +
          'SELECT (SELECT count(*) FROM inserted)::int AS count, NOT EXISTS ' +
          '(SELECT * FROM source EXCEPT ALL SELECT * FROM inserted) AS matches',
          [JSON.stringify(rows)],
        );
        if (!verification.matches || verification.count !== rows.length) throw new Error('Copy verification failed');
        counts[table] = verification.count;
      }
      for (const table of serialTables) {
        const highest = Math.max(snapshot.counters[table] || 0, ...snapshot[table].map(row => row.id), 0);
        await target.query("SELECT setval(pg_get_serial_sequence($1, 'id'), $2, $3)", ['nexus_zone.' + table, Math.max(highest, 1), highest > 0]);
      }
      await target.query('COMMIT');
      return { counts };
    } catch (error) {
      await target.query('ROLLBACK');
      throw error;
    }
  } catch (error) {
    if (transfer) throw error;
    return { phase, code: /^[A-Z0-9_]{1,40}$/i.test(String(error.code)) && error.code ? error.code : 'UNKNOWN' };
  } finally {
    if (target) await target.end().catch(() => {});
  }
}
