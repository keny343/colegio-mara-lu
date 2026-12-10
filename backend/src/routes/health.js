const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const db = require('../config/database');

const router = express.Router();
const CHECK_TIMEOUT_MS = Number(process.env.HEALTH_CHECK_TIMEOUT_MS || 5000);

function withTimeout(promise, timeoutMs = CHECK_TIMEOUT_MS) {
  let timeout;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timeout = setTimeout(() => {
        const error = new Error('Health check timed out');
        error.code = 'HEALTH_CHECK_TIMEOUT';
        reject(error);
      }, timeoutMs);
    }),
  ]).finally(() => clearTimeout(timeout));
}

async function checkDatabase() {
  try {
    await withTimeout(db.query('SELECT 1'));
    return { status: 'ok' };
  } catch (error) {
    return {
      status: 'unavailable',
      code: error.code === 'HEALTH_CHECK_TIMEOUT' ? 'TIMEOUT' : 'DATABASE_UNAVAILABLE',
    };
  }
}

async function checkSupabaseStorage() {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;

  if (!url || !serviceKey) {
    return { status: 'not_configured', code: 'MISSING_CONFIGURATION' };
  }

  try {
    const supabase = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await withTimeout(
      supabase.storage.from('uploads').list('', { limit: 1 })
    );

    if (error) {
      return { status: 'unavailable', code: 'STORAGE_UNAVAILABLE' };
    }

    return { status: 'ok' };
  } catch (error) {
    return {
      status: 'unavailable',
      code: error.code === 'HEALTH_CHECK_TIMEOUT' ? 'TIMEOUT' : 'STORAGE_UNAVAILABLE',
    };
  }
}

router.get('/health/live', (req, res) => {
  return res.status(200).json({
    status: 'ok',
    service: 'colegio-mara-lu-backend',
    timestamp: new Date().toISOString(),
  });
});

async function readinessHandler(req, res) {
  const [database, supabaseStorage] = await Promise.all([
    checkDatabase(),
    checkSupabaseStorage(),
  ]);

  const ready = database.status === 'ok' && supabaseStorage.status === 'ok';

  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ok' : 'degraded',
    checks: {
      database,
      supabaseStorage,
    },
    timestamp: new Date().toISOString(),
  });
}

router.get('/health/ready', readinessHandler);

// Mantém o endpoint histórico e a sua informação "database".
router.get('/health', async (req, res) => {
  const [database, supabaseStorage] = await Promise.all([
    checkDatabase(),
    checkSupabaseStorage(),
  ]);

  const ready = database.status === 'ok' && supabaseStorage.status === 'ok';

  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ok' : 'degraded',
    database: database.status,
    checks: {
      database,
      supabaseStorage,
    },
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
