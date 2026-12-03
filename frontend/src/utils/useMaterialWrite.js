import {useRef,useState} from 'react';
import api from '../api/client';
import {errorMessage} from './materials';
import {createMaterialRequestSession} from './materialRequestSession';

export function useMaterialWrite() {
  const pending=useRef(false),request=useRef(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const run=async(path,body,onSuccess,method='post',financial=true)=>{
    if(pending.current)return;
    if(!request.current)request.current=createMaterialRequestSession();
    pending.current=true;setBusy(true);setError('');
    try{
      const result=await request.current.submit(path+JSON.stringify(body),async key=>{
        const response=await api[method]('/materials'+path,body,{headers:financial?{'Idempotency-Key':key}:{}});
        return response.data;
      });
      await onSuccess?.(result);
    }catch(e){setError(request.current.saved?'Saved successfully, but the view could not refresh. Retry to refresh without recording another entry.':errorMessage(e));}
    finally{pending.current=false;setBusy(false);}
  };
  return {run,busy,error,setError};
}
