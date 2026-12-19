export class ConnectionHealth {
  constructor({staleAfterMs=120000,now=Date.now}={}) {
    this.now=now;this.staleAfterMs=staleAfterMs;
    this.reset();
  }
  reset(){this.cycleStartedAt=this.now();this.lastSuccessAt=null;this.networkFailed=false;}
  startCycle(){this.cycleStartedAt=this.now();this.networkFailed=true;}
  success(){this.lastSuccessAt=this.now();this.networkFailed=false;}
  failed(){this.networkFailed=true;}
  ageMs(){return this.lastSuccessAt===null?null:Math.max(0,this.now()-this.lastSuccessAt);}
  shouldReconnect(polling){return Boolean(polling&&this.now()-Math.max(this.lastSuccessAt??0,this.cycleStartedAt)>this.staleAfterMs);}
  snapshot({desktop,bound,invalid,polling,loggingIn}) {
    const age=this.ageMs();
    let state=!bound?'unbound':invalid?'auth-required':!desktop?'waiting-desktop':loggingIn?'logging-in':
      !polling||age===null?'connecting':this.networkFailed||age>this.staleAfterMs?'reconnecting':'online';
    return {connectionState:state,connected:state==='online',requiresLogin:state==='auth-required',lastPollAgeSeconds:age===null?null:Math.floor(age/1000),lastPollAt:this.lastSuccessAt===null?null:new Date(this.lastSuccessAt).toISOString()};
  }
}
