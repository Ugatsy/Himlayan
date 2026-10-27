import openpyxl
path = r'C:\Users\Jameson\Downloads\HIMLAYAN files\CEMETERY-LOT-RENTAL-CURIFANG-2026.xlsx'
wb = openpyxl.load_workbook(path, data_only=True)
ws = wb[wb.sheetnames[0]]
for r in range(5, 12):
    vals = [str(c.value) if c.value is not None else '' for c in ws[r]]
    print(r, vals)