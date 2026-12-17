from math import sqrt, log, exp
def contrast(a,b,c,d):
    ratio=a*d/(b*c)
    half=1.96*sqrt(sum(1/i for i in [a,b,c,d]))
    return ratio,ratio*exp(-half),ratio*exp(half)
for label,a,b,low,high in [('Sometimes',85,359,1,1.37),('Frequently',787,3172,1.52,2.41)]:
    floor=sqrt(1/a+1/b+1/66+1/358)
    ceiling=log((high+.005)/(low-.005))/3.919927969
    print(label,'crude OR and CI',contrast(a,b,66,358),'minimum log SE',floor,'maximum implied log SE',ceiling)
    assert floor>ceiling
print('For the adjusted point estimate bound, run python3 bound.py from the archive with xlrd and the original gao.xls.')
