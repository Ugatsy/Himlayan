import openpyxl
from collections import Counter
path = r'C:\Users\Jameson\Downloads\HIMLAYAN files\CEMETERY-LOT-RENTAL-CURIFANG-2026.xlsx'
wb = openpyxl.load_workbook(path, data_only=True)
ws = wb[wb.sheetnames[0]]
c15=Counter(); c17=Counter(); c18=Counter(); c19=Counter(); rem=Counter()
for r in range(5, ws.max_row+1):
    vals=[c.value for c in ws[r]]
    if not any(v is not None and str(v).strip()!='' for v in vals): continue
    c15[str(vals[15]).strip() if vals[15] is not None else '']+=1
    c17[str(vals[17]).strip() if vals[17] is not None else '']+=1
    c18[str(vals[18]).strip() if vals[18] is not None else '']+=1
    c19[str(vals[19]).strip() if vals[19] is not None else '']+=1
    rem[str(vals[19]).strip() if vals[19] is not None else '']+=1
print('addr_no(15):', c15.most_common(20))
print('barangay(17):', c17.most_common(20))
print('town(18):', c18.most_common(20))
print('rem(19):', rem.most_common(20))