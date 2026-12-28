from math import exp, log, sqrt
panel4c = [
 ("Ghafur",2,50,10,50), ("Greene",984,1551,4835,7857),
 ("McMurray",44,4187,36,4212), ("Mentz",71,233,81,233),
 ("Morrow",83,673,116,674), ("Sohani",428,7181,150,25048),
 ("Solomon",894,2407,1009,2389), ("Tan",1716,7893,2060,7893),
 ("Tsutsui",25,111,20,112), ("Tumasyan-m",18,31,23,30),
 ("Tumasyan-p",13,27,16,27), ("Tumasyan-r",11,26,15,26),
 ("Vaduganathan",761,2640,878,2622), ("Velazquez",35,440,61,441),
 ("Gao",8,60,17,60)]
panel6b = [
 ("Ghafur",2,50,10,50), ("McMurray",44,4187,36,4212),
 ("Mentz",71,233,81,233), ("Morrow",83,673,116,674),
 ("Solomon",894,2407,1009,2389), ("Tsutsui",25,111,20,112),
 ("Vaduganathan",761,2640,878,2622), ("Velazquez",35,440,61,441),
 ("Gao",8,60,17,60)]
print("Matching rows",len(set(panel6b) & set(panel4c)),"of",len(panel6b))
assert panel6b[3][1:] == (83,673,116,674) != (123,673,92,674)
print("Morrow hospital counts, crude ratio",round((83/673)/(116/674),2))
print("Symptomatic hypotension counts, crude ratio",round((123/673)/(92/674),2))
r = [row[1:] for row in panel6b]
assert [sum(c) for c in zip(*r)] == [1923,10801,2228,10793]
print("Graph events",1923,2228,"Table II",1759,1150)
s = sum(a*m/(n+m) for a,n,b,m in r)
t = sum(b*n/(n+m) for a,n,b,m in r)
y = [log(a*m/(b*n)) for a,n,b,m in r]
v = [1/a+1/b-1/n-1/m for a,n,b,m in r]
q = sum((x-log(s/t))**2/u for x,u in zip(y,v))
w = sum(1/u for u in v)
tau2 = max(0,(q-len(v)+1)/(w-sum(1/u**2 for u in v)/w))
weights = [1/(u+tau2) for u in v]
mu = sum(z*x for z,x in zip(weights,y))/sum(weights)
ci = [round(exp(mu+k/sqrt(sum(weights))),2) for k in (0,-1.96,1.96)]
assert ci == [0.84,0.75,0.94]
print("Figure 6B risk ratio and limits",ci,"Table II",[1.54,1.43,1.65])
