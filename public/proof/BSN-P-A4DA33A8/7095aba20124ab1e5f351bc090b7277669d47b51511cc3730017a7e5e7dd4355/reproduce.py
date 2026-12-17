from math import sqrt, log, exp
def contrast(a,b,c,d):
    ratio=a*d/(b*c)
    half=1.96*sqrt(sum(1/i for i in [a,b,c,d]))
    return ratio,ratio*exp(-half),ratio*exp(half)
counts=[20,15,3,1]
info=(counts[0]+counts[-1])/4+sum(counts[1:3])/2
floor=1/sqrt(info)
print('Information ceiling',info,'minimum SE',floor,'reported SE',.120,'SE from CI',log(3.804/2.377)/3.919927969)
print('Any anxiety versus none, crude OR and CI',contrast(19,20,1757,5347))
assert floor>.1205
