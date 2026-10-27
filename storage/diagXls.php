<?php
require __DIR__ . '/../vendor/autoload.php';
$reader = \PhpOffice\PhpSpreadsheet\IOFactory::createReaderForFile(__DIR__ . '/../CemeteryLotApplicationnewupdated.xls');
$spreadsheet = $reader->load(__DIR__ . '/../CemeteryLotApplicationnewupdated.xls');
$ws = $spreadsheet->getActiveSheet();
$headers = $ws->rangeToArray('A1:AZ1')[0];
foreach ($headers as $i => $h) {
    if ($h !== null) echo ($i+1) . ": " . $h . "\n";
}
echo "total cols=" . count($headers) . " rows=" . $ws->getHighestRow() . "\n";
