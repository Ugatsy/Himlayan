import xlrd
from collections import Counter
path = r'C:\Users\Jameson\Downloads\CEMETERY-LOT-RENTAL-2026-AS-OF-FEB-24.xls'
wb = xlrd.open_workbook(path)
ws = wb.sheet_by_index(0)
loc=Counter(); tomb=Counter(); size=Counter(); pairs=Counter()
for r in range(4, ws.nrows):
    vals=[ws.cell_value(r,c) for c in range(ws.ncols)]
    if not any(str(v).strip() for v in vals): continue
    l=str(vals[6]).strip(); t=str(vals[7]).strip(); s=str(vals[9]).strip()
    loc[l]+=1; tomb[t]+=1; size[s]+=1; pairs[(l,t)]+=1
print('locs', loc)
print('tombs', tomb.most_common(20))
print('sizes', size.most_common(20))
print('distinct pairs', len(pairs))
print('A-? in tomb?')
# any tomb value 118?
print('tomb 118 count', tomb.get('118',0))