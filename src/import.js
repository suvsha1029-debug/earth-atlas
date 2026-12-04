let tiffDecoder;
async function loadDecoder(){
    if(window.GeoTIFF)return window.GeoTIFF;
    if(!tiffDecoder)tiffDecoder=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js';
        script.onload=()=>resolve(window.GeoTIFF);
        script.onerror=()=>{tiffDecoder=null;reject(Error('Connect to the internet for TIFF decoding, or import JSON.'))};
        document.head.append(script);
    });
    return tiffDecoder;
}
$('importGrid').onchange=async e=>{
    const input=e.target,file=input.files[0];if(!file)return;input.disabled=true;
    $('importMessage').textContent='Reading grid…';
    try{
        let width,height,data;
        if(file.name.toLowerCase().endsWith('.json')){
            ({width,height,data}=JSON.parse(await file.text()));
            if(!Array.isArray(data))throw Error('Expected a data array.');
        }else{
            const lib=await loadDecoder(),tiff=await lib.fromBlob(file),img=await tiff.getImage();
            const bbox=img.getBoundingBox(),[sx,sy]=img.getResolution();
            if(sx<=0||sy>=0||bbox.some((x,i)=>Math.abs(x-[-180,-90,180,90][i])>.06))
                throw Error('Expected a full global, north-up geographic grid.');
            width=Math.min(3600,img.getWidth());height=Math.round(width/2);
            data=await img.readRasters({width,height,samples:[0],interleave:true,resampleMethod:'nearest'});
        }
        if(!Number.isInteger(width)||width<=0||width>8192||height!==width/2||data.length!==width*height||!data.every(x=>Number.isInteger(x)&&x>=0&&x<=30))
            throw Error('Check the grid dimensions and Beck class IDs (0–30).');
        grids.climate=grid(width,height,Uint8Array.from(data),assets.classes.climate,'Imported climate grid');
        choose('climate');showPin();$('importMessage').textContent='Showing '+file.name;
    }catch(err){$('importMessage').textContent='Import failed. '+err.message}
    finally{input.disabled=false;input.value=''}
};

