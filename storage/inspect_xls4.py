import sys, xlrd
path=sys.argv[1]
wb=xlrd.open_workbook(path)
ws=wb.sheet_by_index(0)
from collections import Counter
locs=Counter()
tombs=Counter()
pairs=Counter()
for r in range(4, ws.nrows):
    loc=str(ws.cell_value(r,6)).strip()
    tomb=str(ws.cell_value(r,7)).strip()
    if loc or tomb:
        locs[loc]+=1
        tombs[tomb]+=1
        pairs[(loc,tomb)]+=1
print('locs', locs)
print('tombs sample', tombs.most_common(20))
print('num distinct pairs', len(pairs))
print('sample pairs', list(pairs.items())[:20])
PY