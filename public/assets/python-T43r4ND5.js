import{i as o}from"./index-BV9cpSEJ.js";const n="https://cdn.jsdelivr.net/pyodide/v0.27.7/full/",a=String.raw`let py,count;
function print(s){if(count>150000)return;count+=s.length+1;postMessage({line:s.slice(0,150001)+'\n'})}
self.onmessage=async({data:{code,files,csv,pkg}})=>{count=0;try{
 const indexURL='${n}';if(!py){postMessage({progress:'Downloading runtime…'});importScripts(indexURL+'pyodide.js');py=await loadPyodide({indexURL,stdout:print,stderr:s=>print('stderr: '+s)});py.FS.mkdirTree('/home/pyodide/out')}
 postMessage({progress:'Running'});py.FS.chdir('/home/pyodide');for(const f of files)py.FS.writeFile(f.name,f.bytes);
 const packages=['six','more-itertools','python-dateutil','tabulate','pyyaml'];if(packages.includes(pkg)){await py.loadPackage('micropip');py.globals.set('_package',pkg);await py.runPythonAsync('import micropip\nawait micropip.install(_package, deps=False)');print('Installed '+pkg)}
 if(csv)py.globals.set('csv_data',csv);
 const imports=py.pyodide_py.code.find_imports(code);const modules=imports.toJs();imports.destroy();
 if(modules.some(n=>['scipy','pandas','numpy','matplotlib','sklearn','sympy'].includes(n)))postMessage({progress:'Loading scientific packages. Large downloads may strain low-memory devices.'});
 await py.loadPackagesFromImports(code);
 if(modules.includes('matplotlib'))py.runPython('import matplotlib\nmatplotlib.use("Agg")');
 const value=await py.runPythonAsync(code,{filename:'workspace.py'});if(value!==undefined){print(String(value));value?.destroy?.()}
 if(modules.includes('matplotlib'))py.runPython('import matplotlib.pyplot as plt\nfor n in plt.get_fignums(): plt.figure(n).savefig("out/figure%d.png"%n)\nplt.close("all")');
 const out=[];let size=0;for(const name of py.FS.readdir('out')){const path='out/'+name;if(!/^[\w.-]+$/.test(name)||!py.FS.isFile(py.FS.stat(path).mode))continue;size+=py.FS.stat(path).size;if(size>25e6||out.length>=20)break;out.push({name,bytes:py.FS.readFile(path)})}postMessage({end:true,files:out})
 }catch(e){postMessage({error:String(e).replace(/^[\s\S]*?(?=File "workspace.py")/,'').slice(-450)})}}`;async function r(e){const t=e.tool.id==="pandas",i=t?`import pandas as pd, io
df=pd.read_csv(io.StringIO(csv_data))
print(df.shape)
print(df.describe(include="all").to_string())
print(df.isna().sum().to_string())`:e.v.input;if(!e.v.input.trim())throw Error("Enter input first");return o(e,a,{code:i,pkg:e.v["Allow package installs"],csv:t?e.v.input:null,files:await Promise.all(e.files.slice(0,10).map(async s=>({name:s.name.replace(/[^\w.-]/g,"_"),bytes:new Uint8Array(await s.arrayBuffer())})))},Number(e.v["Time limit"]||120)*1e3,!0)}export{r as run,n as runtime};
