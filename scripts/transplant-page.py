import sys, re, pathlib
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent))
from transplant_lib import localize
copy_root, shell_rel, live_file, dest_rel, host, mainre = sys.argv[1:7]
root=pathlib.Path(copy_root)
shell=(root/shell_rel).read_text(encoding='utf-8'); lv=pathlib.Path(live_file).read_text(encoding='utf-8')
sm=re.search(mainre+r'.*?</main>',shell,re.S); lm=re.search(mainre+r'.*?</main>',lv,re.S)
depth=len(pathlib.Path(dest_rel).parts)-1
assert depth==len(pathlib.Path(shell_rel).parts)-1
missing=set()
out=shell[:sm.start()]+localize(lm.group(0),host,'../'*depth,missing,root)+shell[sm.end():]
t=re.search(r'<title>.*?</title>',lv,re.S); out=re.sub(r'<title>.*?</title>',lambda _:t.group(0),out,count=1,flags=re.S)
c=re.search(r'<link rel=["\']canonical["\'][^>]*>',lv); out=re.sub(r'<link rel=["\']canonical["\'][^>]*>',lambda _:c.group(0) if c else '',out,count=1)
d=root/dest_rel; d.parent.mkdir(parents=True,exist_ok=True); d.write_text(out,encoding='utf-8')
print(dest_rel,'missing:'); print('\n'.join(sorted(missing)))
