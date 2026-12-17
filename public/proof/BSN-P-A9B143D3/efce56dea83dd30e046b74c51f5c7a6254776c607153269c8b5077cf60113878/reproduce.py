from math import sqrt, log, exp
def contrast(a,b,c,d):
    ratio=a*d/(b*c)
    half=1.96*sqrt(sum(1/i for i in [a,b,c,d]))
    return ratio,ratio*exp(-half),ratio*exp(half)
groups=[
    ('Sex',[3284,3952],[[1192,1348],[657,797],[624,693]],0,[[1.32],[1.30],[.89]]),
    ('Age',[3155,4081],[[1199,1341],[697,757],[580,737]],1,[[1.77],[1.80],[.69]]),
    ('Occupation',[2250,1809,1404,1773],[[802,630,493,615],[446,364,295,349],[531,230,201,355]],3,[[1.30,.85,1.51],[1.15,.80,1.24],[1.48,.60,.69]])]
for label,totals,counts,ref,reported in groups:
    for outcome,events,printed in zip(['anxiety','depression','poor sleep'],counts,reported):
        cells=[(x,n-x) for n,x in zip(totals,events)]
        c,d=cells.pop(ref)
        for (a,b),pub in zip(cells,printed):
            result=contrast(a,b,c,d)
            print(label,outcome,'using totals minus events' if label=='Sex' and outcome!='poor sleep' else 'direct',a,b,c,d,'published',pub,'computed OR and CI',result)
            assert abs(result[0]-pub)>.005
print('For the separate adjusted-model test, run python3 exact.py from the extracted archive.')
