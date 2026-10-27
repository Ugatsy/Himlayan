import xlrd
path = r'C:\Users\Jameson\Downloads\CEMETERY-LOT-RENTAL-2026-AS-OF-FEB-24.xls'
wb = xlrd.open_workbook(path)
ws = wb.sheet_by_index(0)
print('sheet', ws.name, 'dims', ws.nrows, ws.ncols)
for r in range(0, 8):
    print(r, [ws.cell_value(r,c) for c in range(min(25, ws.ncols))])