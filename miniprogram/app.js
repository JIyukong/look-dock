App({
  onLaunch(){
    const environment=require('./environment')
    if(environment) wx.cloud.init({env:environment})
    this.ready=!!environment
  }
})
