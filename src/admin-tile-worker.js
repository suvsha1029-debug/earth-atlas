self.onmessage=async ({data:{key,url}})=>{
    try{
        const response=await fetch(url);
        if(!response.ok)throw Error('Boundary tile unavailable');
        const bytes=new Uint8Array(await response.arrayBuffer());
        const stream=new Blob([bytes]).stream();
        const [lines,labels]=await new Response(bytes[0]===31 && bytes[1]===139?
            stream.pipeThrough(new DecompressionStream('gzip')):stream).json();
        const lengths=Uint32Array.from(lines,l=>l.length/2);
        const xyz=new Float32Array(3*(lengths.reduce((n,v)=>n+v,0)+labels.length));
        let i=0;
        function point(lon,lat){
            const a=lat*Math.PI/180,b=lon*Math.PI/180,c=Math.cos(a);
            xyz[i++]=c*Math.cos(b);xyz[i++]=c*Math.sin(b);xyz[i++]=Math.sin(a);
        }
        for(const line of lines)for(let j=0;j<line.length;j+=2)point(line[j]/10000,line[j+1]/10000);
        for(const [lon,lat] of labels)point(lon,lat);
        self.postMessage({key,xyz,lengths,labels:labels.map(l=>l.slice(2))},[xyz.buffer,lengths.buffer]);
    }catch(e){self.postMessage({key,error:String(e)});}
};
