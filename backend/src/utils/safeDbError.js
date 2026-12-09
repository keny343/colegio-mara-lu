// Extrai de um erro de base de dados apenas os campos úteis para diagnóstico,
// removendo palavras-passe, certificados e quaisquer segredos conhecidos.
function redact(text, secrets = []) {
  let safe = String(text == null ? '' : text)
    .replace(/(password|passwd|pwd)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[redacted]')
    .replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, '[certificate redacted]');
  for (const secret of secrets) {
    // Segredos muito curtos gerariam substituições absurdas (ex.: "a").
    if (typeof secret === 'string' && secret.length >= 4) {
      safe = safe.split(secret).join('[redacted]');
    }
  }
  return safe;
}

function getSafeDatabaseErrorDetails(error, secrets = []) {
  if (!error) return null;

  return {
    name: error.name || undefined,
    code: error.code || undefined,
    errno: error.errno || undefined,
    sqlState: error.sqlState || undefined,
    fatal: typeof error.fatal === 'boolean' ? error.fatal : undefined,
    syscall: error.syscall || undefined,
    address: error.address || undefined,
    port: error.port || undefined,
    message: redact(error.message || 'Erro sem mensagem', secrets),
  };
}

module.exports = { redact, getSafeDatabaseErrorDetails };