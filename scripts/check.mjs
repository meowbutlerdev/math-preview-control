import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    console.error(`Invalid or unreadable JSON: ${filePath}`);
    throw error;
  }
}

const manifest = readJson('manifest.json');
const pkg = readJson('package.json');
const versions = readJson('versions.json');

const errors = [];
if (manifest.id !== pkg.name) errors.push('package.json name must match manifest.json id.');
if (manifest.version !== pkg.version) errors.push('package.json version must match manifest.json version.');
if (manifest.description !== pkg.description) errors.push('package.json description must match manifest.json description.');
if (!manifest.author || manifest.author !== 'meowbutlerdev') errors.push('manifest.json author must be set to the project maintainer.');
if (!manifest.minAppVersion) errors.push('manifest.json minAppVersion is required.');
if (versions[manifest.version] !== manifest.minAppVersion) errors.push('versions.json must map the current plugin version to minAppVersion.');
if (pkg.allowScripts?.['esbuild@0.28.2'] !== true) errors.push('The reviewed esbuild@0.28.2 install script approval is missing.');
if (pkg.private !== true) errors.push('This repository is not intended for npm publishing; package.json private must remain true.');
if (!fs.existsSync('styles.css')) errors.push('styles.css is required for Live Preview table math and status bar styling.');

const srcFiles = fs.existsSync('src')
  ? fs.readdirSync('src').filter((name) => name.endsWith('.js')).sort()
  : [];
if (srcFiles.length === 0) {
  errors.push('No JavaScript source files found in src/.');
} else {
  for (const name of srcFiles) {
    const fullPath = path.join('src', name);
    try {
      execFileSync(process.execPath, ['--check', fullPath], { stdio: 'pipe' });
    } catch (error) {
      errors.push(`Syntax check failed for ${fullPath}: ${error.stderr?.toString() || error.message}`);
    }
  }
}

if (errors.length) {
  for (const error of errors) console.error(`✖ ${error}`);
  process.exitCode = 1;
} else {
  console.log(`Project metadata & syntax checks passed for ${manifest.id}@${manifest.version} (${srcFiles.length} src modules).`);
}
