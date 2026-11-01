import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as XLSX from 'xlsx';

const sourcePath = new URL('../../../resources/js/Components/Admin/ContractImportModal.tsx', import.meta.url);
const source = readFileSync(sourcePath, 'utf8');
const ast = ts.createSourceFile('ContractImportModal.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Execute the current upload parser without copying it or rendering the UI.
function componentFunction(name, bindings) {
  let declaration;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === name) declaration = node;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(declaration, `Missing component function: ${name}`);
  const { outputText } = ts.transpileModule(`const ${declaration.getText(ast)};\nreturn ${name};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return new Function(...Object.keys(bindings), outputText)(...Object.values(bindings));
}

const buildImportRows = componentFunction('buildImportRows', {});
const cases = [
  ['AUTO-MATCH-001', 'TEST_RCC_IMPORT_BEFORE_PLOT.xlsx', 'TEST NORTH PERSON', 'NMC-NORTH-901', 'NORTH'],
  ['AUTO-MATCH-002', 'TEST_RCC_IMPORT_AFTER_PLOT.xlsx', 'TEST SOUTH PERSON', 'NMC-SOUTH-901', 'SOUTH'],
];
const fixtures = [];
for (const [testId, filename, name, reference, block] of cases) {
  const path = new URL(filename, import.meta.url);
  const bytes = readFileSync(path);
  const workbook = XLSX.read(bytes, { type: 'buffer' });
  assert.equal(workbook.SheetNames.length, 1);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  assert.equal(sheet['!merges'].length, 21);
  const dataRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', range: 5 });
  assert.equal(dataRows.length, 1);
  assert.equal(sheet.B6.v, name);
  assert.equal(sheet.G6.v, `NMC-${block}`);
  assert.equal(sheet.H6.v, reference);
  assert.equal(dataRows[0].filter((cell) => cell !== '').length, 4);
  let parsedRows;
  let error;
  let previewRows;
  const handleFileChange = componentFunction('handleFileChange', {
    setImportFileName: () => {}, setImportResult: () => {},
    setImportPreview: (rows) => { parsedRows = rows; },
    setImportError: (message) => { error = message; },
    standaloneDeceasedOnly: true,
    fetchMatchingPreview: (rows, standalone) => { previewRows = buildImportRows(rows, standalone); },
  });
  await handleFileChange({ target: { files: [{ name: filename, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }] } });
  assert.equal(error, null, `Upload parser failed for ${filename}: ${error}`);
  assert.equal(parsedRows.length, 1);
  assert.equal(parsedRows[0].deceased_name, name);
  assert.equal(parsedRows[0].tomb, reference);
  assert.equal(parsedRows[0].loc, `NMC-${block}`);
  const rows = buildImportRows(parsedRows, true);
  assert.deepEqual(previewRows, rows);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['date_of_birth', 'date_of_death', 'deceased_name', 'loc', 'record_type', 'tomb']);
  assert.equal(rows[0].date_of_birth, null);
  assert.equal(rows[0].date_of_death, null);
  fixtures.push({ test_id: testId, filename, sha256: sha256(bytes), payload: {
    rows, source_file: filename, historical_occupancy_register: true,
  } });
  process.stdout.write(`${testId}: actual upload parser PASS; one standalone row; ${fileURLToPath(path)}\n`);
}
writeFileSync(new URL('parsed-imports.json', import.meta.url), JSON.stringify({
  parser_sha256: sha256(source), fixtures,
}, null, 2) + '\n');
