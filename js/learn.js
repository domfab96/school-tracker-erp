// LEARNING
function openLearningTool(t){
  const urls={khanacademy:'https://www.khanacademy.org',pastquestions:'https://www.myschool.ng/waec-past-questions',library:'https://www.africanstorybook.org',youtube:'https://www.youtube.com/@KhanAcademyAfrica',games:'https://www.mathplayground.com'};
  if(t==='aitutor'){document.getElementById('ai-tutor-section').style.display='block';document.getElementById('ai-tutor-section').scrollIntoView({behavior:'smooth'});}
  else if(urls[t])window.open(urls[t],'_blank');
}
async function sendTutorMessage(){
  const input=document.getElementById('ai-tutor-input'),text=input.value.trim();if(!text)return;input.value='';
  const msgs=document.getElementById('ai-tutor-messages');
  msgs.innerHTML+=`<div class="ai-msg-user" style="align-self:flex-end;">${text}</div>`;
  msgs.innerHTML+=`<div id="tutor-thinking" class="ai-msg-bot" style="color:var(--tx3);">Thinking...</div>`;
  msgs.scrollTop=msgs.scrollHeight;_tutorHistory.push({role:'user',content:text});
  try{
    const res=await fetch('https://fishtrackpro.netlify.app/.netlify/functions/ai-chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({system:'You are a friendly, patient school teacher AI tutor for Nigerian primary and secondary school students. Explain concepts simply and clearly in Nigerian English. Keep answers concise — 3-5 sentences unless more is needed.',messages:_tutorHistory.slice(-8)})});
    const data=await res.json();const reply=data.content?.[0]?.text||'Sorry, could not get a response. Try again.';
    _tutorHistory.push({role:'assistant',content:reply});document.getElementById('tutor-thinking')?.remove();
    msgs.innerHTML+=`<div class="ai-msg-bot">${reply}</div>`;msgs.scrollTop=msgs.scrollHeight;
  }catch(e){document.getElementById('tutor-thinking')?.remove();msgs.innerHTML+=`<div class="ai-msg-bot" style="color:var(--red);">Connection error. Check internet and try again.</div>`;}
}
