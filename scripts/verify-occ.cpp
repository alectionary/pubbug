#include <cstdint>
#include <cstring>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>
using namespace std;

void require(bool ok) {
    if(!ok) throw runtime_error("invalid citation index");
}

int main(int argc,char** argv){
    require(argc==2);
    ifstream in(argv[1],ios::binary);
    uint64_t header[16];
    in.read(reinterpret_cast<char*>(header),sizeof header);
    require(in && !memcmp(header,"PUBOCC01",8));
    auto limit=header[1],blocks=header[2];
    require(limit<=50000000 && limit==blocks*64);
    vector<uint32_t> pointers(2*(blocks+1));
    in.read(reinterpret_cast<char*>(pointers.data()),4*pointers.size());
    require(in && size_t(in.tellg())==pointers.front());
    vector<uint8_t> batch;
    vector<bool> selected(limit);
    uint64_t shared=0;
    for(int dir=0;dir<2;dir++){
        uint64_t nonempty=0,count=0;
        uint64_t sums=0;
        for(size_t bucket=0;bucket<blocks;bucket++){
            size_t index=bucket+dir*(blocks+1);
            size_t bytes=pointers[index+1]-pointers[index];
            require(bytes>=64 && bytes<=4194304 && pointers[index]==in.tellg());
            batch.resize(bytes);
            in.read(reinterpret_cast<char*>(batch.data()),bytes);
            require(bool(in));
            size_t pos=0;
            auto next=[&](){
                uint64_t value=0;
                for(int shift=0;shift<=28;shift+=7){
                    auto part=batch.at(pos++);
                    value|=uint64_t(part&127)<<shift;
                    if(part<128) return value;
                }
                throw runtime_error("invalid integer");
            };
            for(size_t i=0;i<64;i++){
                auto id=bucket*64+i;
                auto degree=next();
                if(!degree) continue;
                require(id>0 && degree<limit);
                nonempty++;
                count+=degree;
                if(dir==0) selected[id]=true;
                if(dir==1 && selected[id]) shared+=degree;
                uint64_t other=0;
                for(size_t j=0;j<degree;j++){
                    auto delta=next();
                    other+=delta;
                    require(delta && other<limit && other!=id && (!dir || selected[other]));
                    sums+=(dir?other*limit+id:id*limit+other);
                }
            }
            require(pos==batch.size());
        }
        cout<<"direction "<<dir<<" nonempty "<<nonempty<<" links "<<count<<" sum "<<sums<<endl;
        require(nonempty==header[3+dir] && count==header[5]);
        if(dir==0) header[15]=sums;
        else require(header[15]==sums);
    }
    require(shared==header[6] && header[9]==size_t(in.tellg()) && in.peek()==EOF);
    cout<<"internal "<<shared<<" verified"<<endl;
}
