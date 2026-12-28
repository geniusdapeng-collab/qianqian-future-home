import {guestCopy} from './model.js'
export function customerHtml(template,p){
  const payload=JSON.stringify(guestCopy(p)).replaceAll('<','\\u003c').replaceAll('>','\\u003e')
  return template.replace('<!--CUSTOMER-->',()=>'<script id="data" type="application/json">'+payload+'</script>')
}
