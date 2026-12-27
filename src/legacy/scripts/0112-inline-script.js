
document.getElementById('download-supplied-text').addEventListener('click',()=>{const text=JSON.parse(document.getElementById('supplied-text-archive').textContent);const url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='工作台整合_完整粘贴来稿.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
