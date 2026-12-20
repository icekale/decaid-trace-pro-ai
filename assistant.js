import { t } from './i18n.js'
import { endpoint, messageRequest, providers, sendRequest } from './assistant-api.js'

const protocols = {responses:'OpenAI Responses',chat:'Chat Completions',messages:'Claude Messages'}

function serviceForm(ui,container) {
  const {append,button,field}=ui
  const form=append('div','',container,'api-config')
  const select=(label,choices)=>{
    const row=append('label','',form,'form-row')
    append('span',label,row)
    const control=append('select','',row,'entry')
    for (const [key,text] of Object.entries(choices)) append('option',text,control).value=key
    return control
  }
  const provider=select(t('服务'),{openai:'OpenAI',deepseek:'DeepSeek',claude:'Claude',relay:t('自建中转')})
  const protocol=select(t('接口协议'),{})
  const version=select('anthropic-version',{'2026-10-21':'2026-10-21','2023-06-01':'2023-06-01'})
  const base=field(form,t('根地址'),'','url')
  base.placeholder='https://relay.example/v1'
  const model=field(form,t('模型'),'')
  const token=field(form,t('临时令牌'),'','password')
  token.autocomplete='one-time-code'
  for (const input of [model,base,token]) {
    input.spellcheck=false
    input.autocapitalize='off'
  }
  const controls={provider,protocol,version,base,model,token}
  for (const [name,control] of Object.entries(controls)) control.dataset.chat=name
  const url=append('small','',container,'api-destination')
  const route=()=>({provider:provider.value,protocol:protocol.value,version:version.value,base:base.value,model:model.value})
  function configure() {
    const service=providers[provider.value]
    base.value=''
    base.parentElement.hidden=provider.value!=='relay'
    model.value=service.model
    protocol.replaceChildren()
    for (const id of service.protocols) {
      append('option',protocols[id],protocol).value=id
    }
    protocol.disabled=protocol.options.length===1
  }
  function destination() {
    version.parentElement.hidden=protocol.value!=='messages'
    try { url.textContent=endpoint(route()) }
    catch (error) { url.textContent=error.message }
  }
  configure()
  destination()
  append('p',t('令牌仅本页使用。测试和问答可能计费。'),container)
  const actions=append('div','',container,'filters')
  const preview=append('pre','',container,'api-preview')
  const confirm=button(container,t('确认发送'),()=>send(pending),'emphasis')
  const cancel=button(container,t('取消'),()=>invalidate())
  const status=append('p','',container)
  status.setAttribute('role','status')
  const reply=append('p','',container,'api-reply')
  reply.setAttribute('aria-live','polite')
  let pending,controller
  function invalidate() {
    controller?.abort()
    controller=null
    pending=null
    confirm.hidden=preview.hidden=cancel.hidden=true
    preview.textContent=status.textContent=reply.textContent=''
    for (const node of actions.children) node.disabled=false
  }
  function change(event) {
    const input=event.target
    if (input===provider && event.type==='change') configure()
    if ([provider,base,protocol,version].includes(input)) token.value=''
    destination()
    invalidate()
  }
  form.addEventListener('change',change)
  form.addEventListener('input',change)
  function prepare(build) {
    if (controller) return
    invalidate()
    try {
      pending=build(route())
      preview.textContent=pending.url+'\n'+JSON.stringify(pending.body,null,2)
      preview.hidden=confirm.hidden=cancel.hidden=false
      confirm.scrollIntoView({block:'nearest'})
    } catch (error) { status.textContent=error.message }
  }
  async function send(request) {
    if (!request || controller || !container.isConnected || ui.gateway.canStop || document.hidden) return
    const current=new AbortController()
    controller=current
    status.textContent=t('读取中…')
    reply.textContent=''
    for (const node of actions.children) node.disabled=true
    confirm.hidden=true
    cancel.hidden=false
    try {
      const result=await sendRequest(request,token.value.trim(),current)
      if (current!==controller || !container.isConnected || document.hidden || ui.gateway.canStop) return
      const usage=result.tokens==null ? '' : ' · '+result.tokens+' tokens'
      status.textContent=request.model+usage
      reply.textContent=result.text
    } catch (error) {
      if (current!==controller) return
      if ([401,403].includes(error.status)) token.value=''
      status.textContent=error.message
    } finally {
      if (current===controller) {
        controller=null
        pending=null
        cancel.hidden=preview.hidden=true
        preview.textContent=''
        for (const node of actions.children) node.disabled=false
      }
    }
  }
  function close() {
    invalidate()
    token.value=''
  }
  invalidate()
  button(actions,t('清除令牌'),close)
  button(actions,t('测试问答'),()=>{
    invalidate()
    try { send(messageRequest(route(),'Reply only OK.',[],true)) }
    catch (error) { status.textContent=error.message }
  })
  return {actions,prepare,invalidate,close}
}

export function assistant(ui) {
  const {append,button,field}=ui
  let talk
  function chat(container,context) {
    if (talk) {
      talk.target.focus()
      talk.target.scrollIntoView({block:'nearest'})
      return
    }
    const panel=append('section','',container,'brew-service')
    const heading=append('div','',panel,'pair-key')
    append('h3',t('对话助手'),heading)
    button(heading,t('收起'),()=>{
      talk.close()
    })
    button(panel,t('怎样读这杯？'),()=>{local.hidden=!local.hidden})
    const local=append('p','',panel,'local-answer')
    local.hidden=true
    const question=field(panel,t('用输入法麦克风听写或打字'),'','textarea')
    question.classList.add('chat-question')
    question.maxLength=2000
    const scopeRow=append('label','',panel,'form-row')
    append('span',t('发送范围'),scopeRow)
    const scope=append('select','',scopeRow,'entry')
    scope.dataset.chat='scope'
    const service=serviceForm(ui,panel)
    function refresh(next) {
      service.invalidate()
      context=next
      local.textContent=next.answer
      scope.replaceChildren()
      append('option',t('只发问题'),scope).value='question'
      if (next.shots.length===2) append('option',t('两杯摘要'),scope).value='pair'
      if (next.shots.length===1) append('option',t('本杯摘要'),scope).value='single'
    }
    refresh(context)
    question.oninput=scope.onchange=service.invalidate
    button(service.actions,t('预览请求'),()=>service.prepare(route=>{
      if (!question.value.trim()) throw Error(t('请先输入问题。'))
      return messageRequest(route,question.value.trim(),scope.value==='question'?[]:context.shots)
    }),'emphasis')
    talk={target:question,refresh,interrupt:service.close,close:()=>{
      service.close()
      panel.remove()
      talk=null
    }}
    question.focus()
    heading.scrollIntoView({block:'start'})
  }
  function close() {
    talk?.close()
  }
  function interrupt() {
    talk?.interrupt()
  }
  return {chat,close,interrupt,refresh:context=>talk?.refresh(context)}
}
