import openpyxl
from collections import Counter
path = r'C:\Users\Jameson\Downloads\HIMLAYAN files\CEMETERY-LOT-RENTAL-CURIFANG-2026.xlsx'
wb = openpyxl.load_workbook(path, data_only=True)
ws = wb[wb.sheetnames[0]]
loc=Counter(); tomb=Counter(); size=Counter()
rows=0
for r in range(5, ws.max_row+1):
    vals=[c.value for c in ws[r]]
    if not any(v is not None and str(v).strip()!='' for v in vals): continue
    rows+=1
    loc[str(vals[5]).strip() if vals[5] is not None else '']+=1
    tomb[str(vals[6]).strip() if vals[6] is not None else '']+=1
    size[str(vals[8]).strip() if vals[8] is not None else '']+=1
print('data rows', rows)
print('loc', loc)
print('tomb top', tomb.most_common(30))
print('size', size)