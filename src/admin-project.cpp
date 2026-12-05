// zig c++ -target wasm32-freestanding -O3 -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--export=project -Wl,--export=__heap_base -o admin-project.wasm admin-project.cpp
// In-place XYZ to CSS screen coordinates. Negative depth marks the hidden hemisphere.
extern "C" void project(float *points,int count,const double *v){
    for(int i=0;i<count;i++){
        float *p=points+i*3;
        double x=p[0],y=p[1],z=p[2];
        double depth=x*v[0]+y*v[1]+z*v[2];
        if(depth*v[9]<=1){p[2]=-1;continue;}
        double k=v[10]/(v[9]-depth);
        p[0]=float(v[11]+k*(x*v[3]+y*v[4]+z*v[5]));
        p[1]=float(v[12]-k*(x*v[6]+y*v[7]+z*v[8]));
        p[2]=1;
    }
}
