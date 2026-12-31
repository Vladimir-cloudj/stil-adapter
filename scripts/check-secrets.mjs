import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const RULES = [
  { name: 'OpenAI/Anthropic-подобный ключ', regex: /\bsk-(?:proj-|live-)?[A-Za-z0-9_-]{20,}\b/gu },
  { name: 'токен GitHub', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/gu },
  { name: 'fine-grained токен GitHub', regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/gu },
  { name: 'ключ AWS', regex: /\bAKIA[0-9A-Z]{16}\b/gu },
  { name: 'ключ Google API', regex: /\bAIza[0-9A-Za-z_-]{35}\b/gu },
  { name: 'токен Slack', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/gu },
  { name: 'приватный ключ', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/gu },
];

const BINARY_EXTENSIONS = /\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip|gz|mp4)$/iu;

function listFiles() {
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { encoding: 'utf8' },
  );
  return [...new Set(output.split('\0').filter(Boolean))];
}

function isEnvFile(file) {
  const base = file.split('/').pop() ?? file;
  return base === '.env' || (base.startsWith('.env.') && base !== '.env.example');
}

const problems = [];
const files = listFiles();

for (const file of files) {
  if (isEnvFile(file)) {
    problems.push(`${file}: файл с секретами не должен попадать в git`);
    continue;
  }
  if (BINARY_EXTENSIONS.test(file) || !existsSync(file)) continue;

  const content = readFileSync(file, 'utf8');
  for (const rule of RULES) {
    rule.regex.lastIndex = 0;
    if (rule.regex.test(content)) {
      problems.push(`${file}: найдено подозрительное значение (${rule.name})`);
    }
  }
}

if (problems.length > 0) {
  console.error('Проверка секретов не пройдена:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(`Проверка секретов пройдена (${files.length} файлов).`);
