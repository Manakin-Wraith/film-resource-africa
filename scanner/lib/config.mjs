import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Load and parse scanner_config.json. Throws (rather than exiting) when missing so callers decide.
export function loadScannerConfig(path = join(process.cwd(), 'scanner_config.json')) {
  if (!existsSync(path)) {
    throw new Error('Missing scanner_config.json — copy from PI_Brain vault to repo root');
  }
  return JSON.parse(readFileSync(path, 'utf-8'));
}
