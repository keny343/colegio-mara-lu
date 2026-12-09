#!/usr/bin/env node
/**
 * Diagnóstico da ligação analítica (conta colegio_bi), fora do servidor web.
 * Lê DB_ANALYTICS_* do ambiente (ou do .env) e imprime um resultado sem segredos.
 *
 *   node scripts/analytics-diagnose.js
 *
 * Código de saída: 0 se tudo estiver correcto, 1 caso contrário.
 */
require('dotenv').config();
const { runDiagnostics } = require('../src/services/analyticsDiagnosticsService');

runDiagnostics()
  .then((result) => {
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  })
  .catch((error) => {
    console.error('Falha inesperada no diagnóstico:', error.code || error.message);
    process.exit(2);
  });