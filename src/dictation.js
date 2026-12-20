import { roastLevel } from './espresso.js'

const traditional = {
  點:'点',轉:'转',兩:'两',調:'调',從:'从',換:'换',淺:'浅',這:'这',個:'个',還:'还',剛:'刚',覺:'觉',
  實:'实',際:'际',記:'记',試:'试',適:'适',應:'应',線:'线',極:'极',為:'为',設:'设',時:'时',動:'动',
  計:'计',劃:'划',畫:'划',沒:'没',確:'确',間:'间',會:'会',約:'约',許:'许',備:'备',過:'过',較:'较',繼:'继',續:'续',細:'细',嗎:'吗',
  議:'议',準:'准',讓:'让',慮:'虑',樣:'样',麼:'么',該:'该',別:'别',並:'并',現:'现',幾:'几',號:'号',預:'预',問:'问',
  後:'后',來:'来',著:'着',終:'终',結:'结',經:'经',機:'机',鐘:'钟',選:'选',萬:'万',隨:'随',請:'请',薦:'荐',壓:'压',溫:'温',變:'变',說:'说',復:'复',
  兒:'儿',頭:'头',標:'标',當:'当',對:'对',檔:'档',將:'将',長:'长',進:'进',錄:'录',錯:'错',減:'减',裡:'里',擰:'拧',
  開:'开',嘗:'尝',週:'周',評:'评',顯:'显',達:'达',幫:'帮',誤:'误',糾:'纠',禮:'礼',緊:'紧',鬆:'松',總:'总',
  論:'论',聽:'听',據:'据',夠:'够',於:'于',協:'协',啟:'启',餅:'饼',勁:'劲'
}
const numerals = '0-9零〇一二三四五六七八九十百千万两'
const readout = '['+numerals+']+(?:[.点]['+numerals+']+)?'
const brewUnit = '(?:秒|分|克|毫|杯(?!流)|度|巴|bar|ml|mm|g|s|°|%)'
const unitValue = new RegExp(readout+brewUnit)
const continuation = '(?:不过|但是|但|然后|接着|后来|随后|之后|中途|最后|最终|结果|又|再|我|就|把它){0,5}'
const correctionPause = new RegExp('(['+numerals+'](?:转|rpm)?)[,;。、\\n]+(?='+continuation+
  '(?:[往向][细粗高低])?[调改换](?:[细粗高低整]?[至回成为到]|(?=['+numerals+']))(?!了?'+unitValue.source+'))','g')
const roastPause = new RegExp('(['+numerals+'转]|rpm)(?=[浅中深]{1,2}度?烘)','g')
const label = '(?:研磨刻度|研磨度?|磨豆刻度|刻度|磨到|磨回|调[细粗]到|^调回)'
const boundary = '了?$|转速|研磨|刻度|磨豆机|流速|出液|杯流|流量|速度|压力|水温|粉量|豆子|烘焙|口感|味道|感觉|喝起来|还是昨天'
const complete = '(?='+boundary+')'
const motorUnit = '(?:转(?!速)(?:[/每]分钟)?|rpm)'
const rpmReading = new RegExp('['+numerals+']'+motorUnit)
const rpmMention = new RegExp('转速|rpm|'+rpmReading.source)
const dialMention = /刻度|研磨|格|磨到|磨回/
const sequence = /后来|最后|最终|结果|然后|接着|随后|中途|之后|所以|于是|实际|其实/
const negation = /不(?!过)|没有?太?|别|未/
const negativeResult = /^(?:太|够|足|稳|对|好|行|明显|协调|上[去来]|起来|出油脂|压住|理想|满意)/
const afterNegation = new RegExp(sequence.source+'|但|不过|可是|而是|因此|反而|却|便|就(?!是)')
const dialChange = new RegExp('[调改换磨往向拧再更][细粗紧松]|(?:^|刻度|研磨度?|稍微?|略|后面|就|又|'+
  sequence.source+')[细粗紧松](?:了|一点|一些|一格|点|些)')
const motorChange = /[提降加减]速|[高低]速档|[快慢]了?一档|转[快慢]/
const rpmChange = new RegExp(motorChange.source+'|提高|降低|加快|减慢|调[高低快慢]|'+
  '(?:^|转速|后来|然后|最后|再|就|又)[高低升降快慢提](?:了|一点|些)')
const adjustment = /[调改换].+|(?:就|又|所以|于是)[调改换]$|[动拧](?:了|过)|往回退|(?:刻度|研磨度?|转速)(?:又|再|也)?变(?:了|过)/
const changeWithoutValue = new RegExp(adjustment.source+'|^或者|之间$')
const correction = /不对|错了|说错|记错|口误|更正|纠正|改口/
const reportedIssue = /(?:口感|味道|流速|流量|压力|进水|杯流|水温|温度)不对劲?/g
const unsure = /不(?:是)?(?:太|很|大|敢)?(?:确定|清楚|肯定)|记得?不[太大]?[清得住]|[说拿吃]不准|忘了|先留空|不[太大]?记得|想不起来|没有?(?:把握|记住|看清|注意看)|存疑|不一定对|印象(?:有点)?模糊|(?:应该|大概|可能)吧$/
const guess = /说不好|心里没底|不知道对不对|猜的|可能不对|没太注意|有点含糊|不确信|没准/
const followUp = new RegExp(sequence.source+'|不是|并非|'+correction.source)
const directedChange = new RegExp('[细粗高低]|'+motorUnit+'$')
const readingToken = new RegExp(readout,'g')
const brewTarget = '(?:水温|温度|压力|流量|流速|进水|出液量?|出杯|粉[量重]|液重|时间|时长|预浸|萃取量|水量)'
const otherMeasurement = new RegExp(brewTarget+'|杯流|首滴|萃取率|峰值|评分|打分|tds')
const brewResult = brewTarget+'(?:就|才|也|变得?)?(?:正常|[快慢高低]了|加快|减慢|提高|降低)'
const changeBoundary = new RegExp(',|(?='+sequence.source+'|'+brewResult+')')
const readingBoundary = new RegExp('(['+numerals+'](?:转|rpm|'+brewUnit+')?)'+
  '(?=转速|刻度|研磨|'+otherMeasurement.source+'|(?:[又再就]|稍?微|往回){0,2}[调改换拧动])','g')
const fieldSequence = new RegExp('('+otherMeasurement.source+'|刻度|研磨度?|转速)(?:'+sequence.source+')','g')
const unitValues = new RegExp(unitValue.source,'g')
const degreeTarget = new RegExp('[调改换][高低细粗整]?[到至成为回]了?('+readout+')度','g')
const previousTemperature = new RegExp('(水温|温度)从?'+readout+'度?(?='+degreeTarget.source+')','g')
const brewAdjustment = new RegExp(brewTarget+'(?:又|再|也|就)?[调改换]|'+
  '[调改换][高低快慢大小整节]?了?(?:完|的是|一?下|一点)?(?!出(?:液量?|杯)['+numerals+'])'+brewTarget+'|'+
  '[调改换](?:[高低快慢大小整]?[到至成为回]|[高低快慢大小])了?'+unitValue.source,'g')
const beanChange = /(?:换|改用|改成)[^调改换]{0,8}豆(?!机)|豆子?换/g
const measurementPause = new RegExp('(一点|一些|一格|一档)(?='+otherMeasurement.source+')','g')
const measuredValue = new RegExp('(?:'+otherMeasurement.source+'|粉|出)'+
  '(?:峰值|平均|最[高低大小快慢]|大[概约]|从|是|为|在|约|设[定在为]|调[高低]?|[提升降改]|到了?|达到){0,3}'+
  readout+'(?:又?[升降]?到'+readout+')?','g')
const otherNumbers = new RegExp(readout+'(?:[:比]'+readout+'|进'+readout+'出)|进'+readout+'出'+readout+'|第'+readout+'[次杯把]|\\b(?!rpm|tds)[a-z]+[0-9]+','g')
const statement = /^(?:我的?|这一?[杯次把]的?|本[杯次]的?|今天(?:晚上|的)?|早上|上午|下午|刚才那杯|刚才|刚刚?|萃取(?!量|率)|咖啡|第一杯|已经|实际|现在|目前|最后|最终|后来|磨豆机的?|肯定|确定|用的|用了?|是|把|从){0,8}/
const initialSetting = /^(?:[一最刚]?开始|原来|本来|起初|先用)是?(?=.+[调改换])/
const shotName = /^(?:这一?杯|本杯)[^要能会想用调改试磨刻转0-9]{1,12}?(?=研磨|刻度|转速)/
const dose = new RegExp('^粉量'+readout+'(?:g|克)')
const startsWithSetting = new RegExp('^(?:'+label+'|转速|'+readout+motorUnit+')')
const earlierShot = /昨天|前天|上一?[回次杯把]|^我?之前/
const nextShot = /下一?个?[次回杯把周月]|下礼拜|改天|明[天日早晚儿]|后天|^以后/
const plannedTrial = new RegExp('^试(?:一?试|一下)?(?:刻度|研磨度?|转速)?'+readout+motorUnit+'?[吧啊]?$')
const trialReading = new RegExp('^试(?:的|了(?:一下)?|过了?|出来?)是?('+readout+')了?$')
const trialSuffix = /^下一?[次回杯把]再?试(?:一?试|一下)?[吧啊]?$/
const pause = /^[嗯啊哦]?先?等一?下/
const plannedTime = /^(?:[等待过]一?会儿?|稍等|稍后|晚点|回头)/
const comparison = /还是昨天|比(?:昨天|上一?[回次杯把])|[跟和](?:昨天|上一?[回次杯把])一样/g
const currentShot = /^(?:今天|这一?[杯次把]|本杯|刚才|实际用了|现在)/
const future = /[等待过]一?会|等一?下|一会儿|稍后|晚点|回头|准备|打算|计划|预计|原定|理论上|本应|想|试|建议|提议|推荐|请|希望|考虑|考量|需要|^(?:接下来|应该|我会|可以)$|可以(?:稍微)?调|[会要该得](?:把|用|选|调)|会(?:更|好些)|应当|最好(?!喝)|目标是?(?:刻度|转速)|若|例如|比如|将要/
const question = /吗|是否|应否|是不是|会不会|怎样|怎么|能否|可否|能不能|要不要|如果|假如|假设|要是|有没有|几号刻度|提问|想问/

function reading(directions,unit='') {
  const change = '(?:(?:[往向]['+directions+'])?(?:调['+directions+'整]?|改|换)(?:至|回|成|为|到)|[调改换](?=['+numerals+']))'
  const assignment = '也?(?:是|还是|为|用了|用|在|到|设在|设为|[肯确]定是|固定[在为]|'+change+')?了?'
  const previous = '(?:(?:[从由]|一?开始是?|原来是?|先是)?'+readout+unit+' ?'+continuation+change+'了?)*'
  return assignment+previous+'('+readout+')'+unit+complete
}

const settings = new RegExp(label+reading('细粗')+'|转速'+reading('高低',motorUnit+'?')+'|^'+reading('高低',motorUnit),'g')
const roast = new RegExp('(?:^|这杯|本杯|今天|这次|是|用了|用|选|包|批|豆子?|烘焙度|烘焙程度)'+
  '((?:中[浅深]?|浅|深)度?烘焙?|(?:medium[-_]?(?:light|dark)|light|medium|dark)roast)(?=的|豆|咖啡|'+boundary+')','g')

function spokenNumber(value,motor=false) {
  const digits = '零一二三四五六七八九'
  const normalized = value.replace(/两/g,'二').replace(/[〇零一二三四五六七八九]/g,char=>String(Math.max(0,digits.indexOf(char)))).replace('点','.')
  const [whole,decimal] = normalized.split('.')
  if (decimal!==undefined && !/^\d{1,4}$/.test(decimal)) return ''
  if (/^\d+$/.test(whole)) return normalized
  const units = {'十':10,'百':100,'千':1000,'万':10000}
  let previous=100000,total=0,digit='',gap=false
  for (const char of whole) {
    const unit = units[char]
    if (!unit) {
      if (char==='0') { gap=true; continue }
      if (digit) return ''
      digit=char
      continue
    }
    if (unit>=previous || !digit && !(unit===10 && !total)) return ''
    total+=Number(digit||1)*unit
    previous=unit
    digit=''
    gap=false
  }
  if (!total) return ''
  if (previous>10 && digit && !gap) {
    if (!motor || decimal!==undefined || previous>1000) return ''
    return String(total+Number(digit)*previous/10)
  }
  return (total+Number(digit))+(decimal===undefined?'':'.'+decimal)
}

function unresolvedReading(text) {
  const rest=text.replace(otherNumbers,'').replace(measuredValue,'').replace(unitValues,'')
  for (const match of rest.matchAll(readingToken)) {
    const word=match[0]
    const after=rest.slice(match.index+word.length)
    if (/^[一两]$/.test(word) && /^[点些下把次回样直贯起开口包般段半种个共]/.test(after)) continue
    return true
  }
  return false
}

function differentScale(first,last) {
  return Math.max(first,last)>=10*Math.max(1,Math.min(first,last))
}

function ambiguousChange(match,number,otherKnown,motor) {
  const readings=match.match(readingToken)
  if (readings.length<2 || directedChange.test(match)) return false
  if (otherKnown && (match.includes(' ') || sequence.test(match))) return true
  return differentScale(spokenNumber(readings[readings.length-2],motor),number)
}

function proposed(text) {
  const intent=text.replace(/还想再?调(?:一下)?$|想继续调$|想复现$|觉得|记得|显得|没想到|第一次尝试|试[了过的出]/g,'')
  return question.test(text) || future.test(intent)
}

export function spokenFields(value) {
  const candidates = {grind:new Set(),rpm:new Set(),speed:new Set(),taste:new Set(),roast:new Set()}
  const cleaned = value.slice(0,2000)
    .replace(/[\u3400-\u9fff]/g,char=>traditional[char] || char)
    .replace(/(转速\s*\d{1,2}),(?=\d{3}(?:\D|$))/g,'$1')
    .replace(/((?:刻度|研磨度?)\s*\d+),(\d{1,4})(?=\s*[,，。\n]|$)/g,'$1.$2')
    .normalize('NFKC').toLowerCase()
    .replace(/([0-9零〇一二三四五六七八九十百千万两])\s+(?=[0-9零〇一二三四五六七八九十百千万两]+\s*(?:转(?!速)|rpm))/g,'$1,')
    .replace(/[^\S\n]+/g,'')
    .replace(/请(?:帮我)?(?:记录|记下|记一下)/g,'')
    .replace(correctionPause,'$1 ')
    .replace(roastPause,'$1,')
    .replace(measurementPause,'$1,')
    .replace(/(建议|推荐|提议|请|计划|准备|打算|想问)[,、]/g,'$1')
    .replace(/\?/g,'吗,')
    .replace(/(?:不过|但是|但|而)(?=这杯|这一杯|本杯|今天|这次|现在)/g,',')
    .replace(/([0-9零〇一二三四五六七八九十百千万两转])(?=这杯|这一杯|本杯|今天|这次|现在)/g,'$1,')
  const parts = cleaned.split(/[,。!;、\n]+|(?=下一?[次回杯把]|明天|实际用了|我想试|打算)/g).filter(Boolean)
  const uncertain = new Set()
  const both = ['grind','rpm']
  let context='current', recent=[]
  function pick(match,dial,rpm,withUnit) {
    const key = dial ? 'grind' : 'rpm'
    const number = spokenNumber(dial || rpm || withUnit,!dial)
    const other = dial ? 'rpm' : 'grind'
    if (ambiguousChange(match,number,candidates[other].size,!dial)) {
      uncertain.add(key)
      if (candidates[other].size) uncertain.add(other)
      return ''
    }
    const valid = key==='rpm' ? /^\d{1,5}$/.test(number) && +number>0 : /^\d{1,6}(?:\.\d{1,4})?$/.test(number)
    if (valid) candidates[key].add(number)
    else uncertain.add(key)
    recent.push(key)
    return ''
  }
  function invalidate(text,fallback=recent) {
    const grind=dialMention.test(text) || dialChange.test(text)
    const rpm=rpmMention.test(text) || rpmChange.test(text)
    if (grind && candidates.grind.size) uncertain.add('grind')
    if (rpm && candidates.rpm.size) uncertain.add('rpm')
    if (!grind && !rpm) {
      for (const key of fallback) if (candidates[key].size) uncertain.add(key)
    }
  }
  function readingScope(text) {
    const trial=text.match(trialReading)
    if (!trial || recent.length!==1) return both
    const [key]=recent
    const [previous]=candidates[key]
    const [other]=candidates[key==='grind'?'rpm':'grind']
    const value=spokenNumber(trial[1],key==='rpm')
    if (!value || !previous || differentScale(previous,value)) return both
    return !other || differentScale(other,value) ? recent : both
  }
  function checkChange(text) {
    const dialAdjusted=dialChange.test(text) || dialMention.test(text) && changeWithoutValue.test(text)
    if (dialAdjusted && candidates.grind.size) uncertain.add('grind')
    if (candidates.rpm.size && (motorChange.test(text) || rpmReading.test(text))) uncertain.add('rpm')
    if (unresolvedReading(text)) return invalidate(text,readingScope(text))
    if (rpmMention.test(text) && (rpmChange.test(text) || changeWithoutValue.test(text))) return invalidate(text)
    const measured=otherMeasurement.test(text)
    if (measured || unitValue.test(text) || /豆(?!机)/.test(text)) {
      if (candidates.grind.size && !/水温|温度/.test(text)) {
        for (const match of text.matchAll(degreeTarget)) {
          const degrees=Number(spokenNumber(match[1]))
          if (degrees<50 || degrees>100) uncertain.add('grind')
        }
      }
      const remaining=text.replace(brewAdjustment,'').replace(beanChange,'')
      if (adjustment.test(remaining) || !measured && rpmChange.test(remaining)) invalidate(remaining,both)
      return
    }
    if (rpmChange.test(text) || changeWithoutValue.test(text)) invalidate(text,both)
    else if (correction.test(text) || /[加减]了(?:点|些)$/.test(text)) invalidate(text)
  }
  function reconsider(text) {
    if (!text) return
    const fields=text.replace(previousTemperature,'$1')
      .replace(/协调|(?:口感|味道|质感|油脂)(?:略|稍微?)[细粗]/g,'')
      .replace(/(?:[波启晃抖振震流]|粉饼|手柄(?:有点)?松)动(?=了|过)|手柄拧|压力往回退/g,',')
      .replace(/(流速|流量|杯流|水流|进水|出液|萃取)(?:后来|之后|又|开始){0,2}(?:[加减]速|转[快慢])/g,'$1,')
      .replace(fieldSequence,'$1').replace(readingBoundary,'$1,')
    for (const field of fields.split(changeBoundary)) checkChange(field)
  }
  function reconsiderAfterNegation(before,parts) {
    for (const part of parts) {
      const rest=part.replace(/^(?:马上|立即|直接|立刻)?就/,'')
      const blockedRise=before.endsWith('上') && /^[去来]/.test(part)
      const start=blockedRise || negativeResult.test(rest) ? 0 : rest.search(afterNegation)
      if (start>=0) reconsider(rest.slice(start))
      before=part
    }
  }
  let explicitShot=false
  for (const [index,text] of parts.entries()) {
    if (currentShot.test(text)) {
      context='current'
      explicitShot=true
    } else if (/^(口感|喝起来|味道)/.test(text)) context='current'
    if (nextShot.test(text)) context='future'
    if (context==='future') {
      const previous=parts[index-1] || ''
      if (correction.test(text)) {
        const next=parts[index+1] || ''
        if (/^(?:不对|说错了|记错了|口误)$/.test(text) && (nextShot.test(next) || plannedTrial.test(next))) continue
        context='proposal'
        reconsider(text)
      } else if (/^(?:后来|实际|其实)/.test(text) && nextShot.test(previous) && !unresolvedReading(previous)) {
        reconsider(text)
      }
      continue
    }
    const corrected=correction.test(text.replace(reportedIssue,'')) || /不是|并非|没用/.test(text)
    const [clause,...negated]=corrected ? [text] : text.split(negation)
    if (earlierShot.test(text.replace(comparison,''))) {
      context=unresolvedReading(text) ? 'earlier' : 'proposal'
      const start=clause.search(followUp)
      if (start>=0) reconsider(clause.slice(start))
      else if (clause.includes(' ')) reconsider(clause.slice(clause.indexOf(' ')+1))
      reconsiderAfterNegation(clause,negated)
      continue
    }
    if (context==='earlier') {
      if (followUp.test(text) || changeWithoutValue.test(text) || dialChange.test(text) || rpmChange.test(text)) reconsider(text)
      continue
    }
    if (unsure.test(text) || guess.test(text)) {
      const next=parts[index+1] || ''
      if (/^包括|也是$/.test(next)) invalidate(next,[])
      const dial=dialMention.test(text), motor=rpmMention.test(text)
      if (dial) uncertain.add('grind')
      if (motor) uncertain.add('rpm')
      if (!dial && !motor && !otherMeasurement.test(text) && !/^(其他|其它|口感|味道)/.test(text)) {
        invalidate('',text.includes('都') ? both : recent)
      }
      const start=/(?:不知道对不对|可能不对)$/.test(text) ? -1 : text.search(correction)
      reconsider(start<0 ? text : text.slice(start))
      continue
    }
    if (pause.test(text)) context='pause'
    if (context==='pause') {
      const before=uncertain.size
      reconsider(text.replace(pause,''))
      if (uncertain.size>before) context='current'
      continue
    }
    if (plannedTime.test(text)) {
      context='proposal'
      reconsider(text.replace(plannedTime,''))
      continue
    }
    if (proposed(text)) {
      context='proposal'
      const start=text.search(followUp)
      if (start>=0) {
        const change=text.slice(start).replace('试着','')
        if (!proposed(change)) reconsider(change)
      }
      continue
    }
    if (context==='proposal' || corrected) {
      reconsider(text)
      continue
    }
    const adjustTaste = /还想再?调|想继续调/.test(clause)
    const tentative = /好像|应该|大概|可能|好似|或者|也许|估计|似乎|平时|常用|通常|一般用|约|疑似|据说|听说|[到至].*之间|[0-9零一二三四五六七八九十](?:或|还是|到|至|[-~]|和)[0-9零一二三四五六七八九十]/.test(text)
    let remaining = clause.replace(shotName,'').replace(statement,'').replace(initialSetting,'').replace(dose,'')
    if (!tentative && startsWithSetting.test(remaining)) {
      if (!explicitShot && trialSuffix.test(parts[index+1])) {
        invalidate('',both)
        continue
      }
      recent=[]
      remaining=remaining.replace(settings,pick)
    }
    if (!adjustTaste) reconsider(remaining)
    reconsiderAfterNegation(clause,negated)
    if (tentative) continue
    const speed = clause.match(/(?:流速|出液|杯流|流量|速度|水流|流得|流的|流出来)(?:感觉|是|偏|略|略微|稍微|稍|稍稍|有点|有一点|有些|太|比较|很|还|有点儿|偏了|特别|明显|更|比昨天|比上一?杯){0,3}(快|慢|刚好|正好|合适)/) || clause.match(/^偏(快|慢)/)
    if (speed) candidates.speed.add(speed[1]==='快'?'fast':speed[1]==='慢'?'slow':'right')
    if (/^(还行|还可以)|(?:喝起来|味道|口感|这杯|喝着|感觉)(?:也|挺)?(?:还行|还可以|一般般)/.test(clause)) candidates.taste.add('ok')
    if (adjustTaste) candidates.taste.add('adjust')
    if (!/烘焙v[23]|自适应|曲线|配方/.test(clause)) {
      for (const match of clause.matchAll(roast)) candidates.roast.add(roastLevel(match[1]))
    }
  }
  const result={}
  for (const [key,set] of Object.entries(candidates)) {
    if (set.size===1 && !uncertain.has(key)) result[key]=[...set][0]
  }
  return result
}
