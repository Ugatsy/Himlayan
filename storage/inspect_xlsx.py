import openpyxl
files = [
 r'D:\CapSProj\himlayan-cemetery-management\CemeteryLotApplicationnewupdated.xls',
 r'D:\CapSProj\himlayan-cemetery-management\storage\app\private\app\temp\imports\8017c124-1b43-40d6-8444-e39d16b74ee4.xls',
 r'D:\CapSProj\himlayan-cemetery-management\storage\app\private\app\temp\imports\f6409bdb-7300-4148-9039-fec5a92a594b.xls',
]
for f in files:
    print('===', f)
    try:
        wb = openpyxl.load_workbook(f)
        ws = wb.active
        print('sheet:', ws.title, 'dims:', ws.dimensions)
        for i,row in enumerate(ws.iter_rows(min_row=1, max_row=2, values_only=True), start=1):
            print(i, row)
    except Exception as e:
        print('err', e)