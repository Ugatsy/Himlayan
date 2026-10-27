import sys, openpyxl
for path in sys.argv[1:]:
    print('='*80)
    print(path)
    wb=openpyxl.load_workbook(path, data_only=True)
    ws=wb[wb.sheetnames[0]]
    print('dims', ws.dimensions)
    for r in range(1, min(6, ws.max_row+1)):
        vals=[str(c.value) if c.value is not None else '' for c in ws[r]]
        print(r, vals)
PY