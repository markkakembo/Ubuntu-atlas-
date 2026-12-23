const results=document.querySelector('#results')
const add=(tag,text,parent=results)=>{
  const element=document.createElement(tag)
  element.textContent=text
  parent.append(element)
  return element
}
try {
  const response=await fetch('checks.json',{cache:'no-cache'})
  if (!response.ok) throw Error(response.status)
  const {commit,run,finished,groups}=await response.json()
  add('p',groups.reduce((n,g)=>n+g.passed.length,0)+' checks passed').className='total'
  const about=add('p','Finished '+finished.slice(0,16).replace('T',' ')+' UTC. ')
  if (run) add('a','Full log for this run',about).href=run
  if (commit) {
    about.append(' · ')
    add('a','Code version '+commit.slice(0,7),about).href='https://github.com/markkakembo/Ubuntu-atlas-/commit/'+commit
  }
  for (const {name,passed} of groups) {
    add('h2',name+' ('+passed.length+')')
    const list=add('ul','')
    for (const check of passed) add('li',check,list)
  }
} catch {
  add('p','No test results are recorded with this copy of the site.')
}
