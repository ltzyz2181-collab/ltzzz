#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const fixturesDir = path.join(__dirname, '../fixtures');
const outputDir = path.join(__dirname, '../output');

if (!fs.existsSync(outputDir)){
    fs.mkdirSync(outputDir);
}

function calculateFileHash(filePath) {
  const fileBuffer = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(fileBuffer).digest('hex');
}

function generateManifest(fixtures) {
  const manifest = {
    files: [],
    source_sha: 'unavailable', // Placeholder for actual source SHA
    generated_at: new Date().toISOString()
  };

  for (const fixture of fixtures) {
    const hash = calculateFileHash(path.join(fixturesDir, fixture));
    manifest.files.push({
      name: fixture,
      sha256: hash
    });
  }

  return manifest;
}

function exportAuditBundle() {
  const fixtures = fs.readdirSync(fixturesDir);

  const manifest = generateManifest(fixtures);

  const bundlePath = path.join(outputDir, `audit-bundle-${Date.now()}.json`);
  fs.writeFileSync(bundlePath, JSON.stringify(manifest, null, 2));

  console.log(`Audit bundle exported to ${bundlePath}`);
}

exportAuditBundle();