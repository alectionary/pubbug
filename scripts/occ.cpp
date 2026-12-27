#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
using namespace std;

using Id = uint32_t;
using List = vector<Id>;
constexpr Id group = 64;
constexpr Id ceiling = 50000000;
constexpr uint64_t header = 128;

void check(bool valid, const char* message) {
    if (!valid) throw runtime_error(message);
}

template<class Visit>
uint64_t scan(const char* archive, Visit visit) {
    string path(archive);
    check(!path.empty() && path.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._/-")==string::npos && path.front()!='-', "invalid path");
    FILE* stream = popen(("unzip -p "+path+" open_citation_collection.csv").c_str(),"r");
    char line[128];
    check(stream && fgets(line,sizeof(line),stream) && strcspn(line,"\r\n")==17 && !strncmp(line,"citing,referenced",17), "invalid fields");
    uint64_t rows=0, excluded=0;
    while (fgets(line,sizeof(line),stream)) {
        const char* p=line;
        auto number=[&](){
            uint64_t x=0;
            while (*p>='0' && *p<='9') {
                x=x*10+(*p++-'0');
                if(x>=ceiling) x=ceiling;
            }

            return Id(x);
        };
        Id from=number();
        check(*p++==',',"invalid separator");
        Id to=number();
        if (*p=='\r') p++;
        check(*p=='\n' || !*p,"unexpected column");
        if (!from || !to || from>=ceiling || to>=ceiling) {
            if (++excluded<=5) cerr<<"out of scope "<<line;
        } else if (from!=to) visit(from,to);
        ++rows;
    }
    check(!ferror(stream) && pclose(stream)==0, "archive failed");
    cerr<<"excluded "<<excluded<<endl;
    return rows;
}

void emit(ostream& out, Id x) {
    while (x>=128) {
        out.put(char((x&127)|128));
        x>>=7;
    }
    out.put(char(x));
}

List offsets(const List& counts) {
    List index(counts.size()+1);
    uint64_t total=0;
    for (size_t i=0;i<counts.size();++i) {
        total+=counts[i];
        check(total<500000000,"edge budget exceeded");
        index[i+1]=total;
    }
    return index;
}

struct Graph {
    List start,edges;
    Graph(const List& counts):start(offsets(counts)),edges(start.back()) {}
    Id write(ofstream& out, List& pointers, bool deduplicate) {
        Id filled=0;
        for(Id i=0;i+1<start.size();i++) {
            if(i%group==0) {
                check(uint64_t(out.tellp())<UINT32_MAX,"file too large");
                pointers.push_back(out.tellp());
            }
            auto a=edges.begin()+start[i], b=edges.begin()+start[i+1];
            if(deduplicate) {
                sort(a,b);
                b=unique(a,b);
                fill(b,edges.begin()+start[i+1],0);
            }
            emit(out,b-a);
            if(a!=b) filled++;
            Id previous=0;
            for(;a!=b;++a) {
                check(*a>previous,"unsorted or duplicate");
                emit(out,*a-previous);
                previous=*a;
            }
        }
        pointers.push_back(out.tellp());
        return filled;
    }
};

int main(int argc,char** argv) {
    check(argc==4 && *reinterpret_cast<const unsigned char*>(&group)==64,"usage: occ archive count output (little endian)");
    Id goal=stoul(argv[2]);
    check(goal>0 && goal<ceiling,"invalid goal");
    List degree(ceiling);
    Id maximum=0;
    auto rows=scan(argv[1],[&](Id s,Id t){ degree[s]++; maximum=max(maximum,max(s,t)); });
    Id size=(maximum/group+1)*group;
    degree.resize(size);
    Id cutoff=0, selected=0;
    for(Id i=1;i<size;i++){
        if(!degree[i]) continue;
        if(selected<goal) {
            selected++;
            cutoff=i;
        } else if (i!=32678530 && i!=32876694 && i!=34325124 && i!=33540128 && i!=39652367 && i!=39652428) degree[i]=0;
    }
    check(selected>=goal,"not enough sources");
    Graph forward(degree);
    cerr<<"rows "<<rows<<" cutoff "<<cutoff<<" max "<<maximum<<" allocated "<<forward.edges.size()<<endl;
    check(rows==scan(argv[1],[&](Id s,Id t){
        if(!degree[s]) return;
        forward.edges[forward.start[s+1]-degree[s]--]=t;
    }),"input changed");
    check(count(degree.begin(),degree.end(),0U)==size,"counts changed");
    Id blocks=size/group;
    List pointers;
    ofstream out(argv[3],ios::binary|ios::trunc);
    check(bool(out),"output unavailable");
    out.seekp(header+8ull*(blocks+1));
    Id sources=forward.write(out,pointers,true);
    for(auto t:forward.edges) if(t) degree[t]++;
    Graph reverse(degree);
    uint64_t internal=0;
    for(Id s=1;s<size;++s){
        for(Id j=forward.start[s];j<forward.start[s+1];++j){
            Id t=forward.edges[j];
            if(!t) continue;
            internal+=forward.start[t+1]!=forward.start[t];
            reverse.edges[reverse.start[t+1]-degree[t]--]=s;
        }
    }
    Id targets=reverse.write(out,pointers,false);
    for(Id s=1;s<size;++s)
        for(Id j=forward.start[s];j<forward.start[s+1];++j){
            Id t=forward.edges[j];
            if(t) check(reverse.edges.at(reverse.start[t]+degree[t]++)==s,"reverse mismatch");
        }
    check(sources>=goal && pointers.size()==2*(blocks+1),"incomplete");
    uint64_t bytes=out.tellp();
    check(bytes<UINT32_MAX,"file too large");
    array<uint64_t,15> info={size,blocks,sources,targets,reverse.edges.size(),internal,cutoff,rows,bytes};
    out.seekp(0);
    out.write("PUBOCC01",8);
    out.write(reinterpret_cast<char*>(info.data()),sizeof(info));
    out.write(reinterpret_cast<char*>(pointers.data()),pointers.size()*4);
    out.close();
    check(bool(out),"incomplete file");
    cerr<<"sources "<<sources<<" targets "<<targets<<" pairs "<<reverse.edges.size()<<" internal "<<internal<<" bytes "<<bytes<<endl;
}
