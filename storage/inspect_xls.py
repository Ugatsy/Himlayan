import xlrd
f = r'D:\CapSProj\himlayan-cemetery-management\storage\app\private\app\temp\imports\8017c124-1b43-40d6-8444-e39d16b74ee4.xls'
wb = xlrd.open_workbook(f)
ws = wb.sheet_by_index(0)
print('sheet:', ws.name, 'dims:', ws.nrows, ws.ncols)
for r in range(min(10, ws.nrows)):
    print(r, [ws.cell_value(r,c) for c in range(ws.ncols)])
