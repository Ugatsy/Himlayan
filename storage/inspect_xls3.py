import sys, xlrd
for path in sys.argv[1:]:
    print('='*90)
    print(path)
    wb=xlrd.open_workbook(path)
    ws=wb.sheet_by_index(0)
    print('sheet:', ws.name, 'dims:', ws.nrows, ws.ncols)
    for r in range(min(5, ws.nrows)):
        print(r, [ws.cell_value(r,c) for c in range(ws.ncols)])