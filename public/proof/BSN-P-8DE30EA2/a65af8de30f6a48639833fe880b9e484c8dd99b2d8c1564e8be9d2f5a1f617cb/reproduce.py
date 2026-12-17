from math import sqrt
from statistics import pvariance

def estimate(rows):
    differences = [a/(a+b)-c/(c+d) for a,b,c,d in rows]
    variances = [a*b/(a+b)**3+c*d/(c+d)**3 for a,b,c,d in rows]
    def weighted(t):
        weights = [1/(v+t) for v in variances]
        mean = sum(w*x for w,x in zip(weights, differences))/sum(weights)
        return weights, mean
    initial = pvariance(differences)
    weights, mean = weighted(initial)
    tau2 = initial*sum(w*(x-mean)**2 for w,x in zip(weights,differences))/(len(rows)-1)
    weights, mean = weighted(tau2)
    margin = 1.959964/sqrt(sum(weights))
    print("Percentage points and 95% interval", [round(100*x,2) for x in (mean,mean-margin,mean+margin)])
    print("Weights (%)", [round(100*w/sum(weights),2) for w in weights])

plot = [(2,28,29,29),(1,28,27,27),(0,30,29,29),(0,74,75,75)]
earlier = [(2,28,1,29),(1,28,1,27),(0,30,1,29),(0,74,0,75)]
print("Control totals in supplement", [c+d for a,b,c,d in plot])
estimate(plot)
print("With Zhang Figure 3c counts, a sensitivity check")
estimate(earlier)
print("Excluding the trial with no events in either arm")
estimate(earlier[:3])
