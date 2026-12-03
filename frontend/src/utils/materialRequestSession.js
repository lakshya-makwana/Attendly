// A form owns one session. Lost responses retain their key; committed responses survive refresh errors.
export const createMaterialRequestSession = (makeKey = () => crypto.randomUUID().replaceAll('-','')) => {
  let request=null;
  return {
    get saved(){return !!request && Object.hasOwn(request,'result');},
    async submit(signature,send){
      if(request?.signature!==signature)request={signature,key:makeKey()};
      const current=request;
      if(Object.hasOwn(current,'result'))return current.result;
      if(!current.pending)current.pending=send(current.key).then(result=>{current.result=result;return result;}).finally(()=>{current.pending=null;});
      return current.pending;
    }
  };
};
