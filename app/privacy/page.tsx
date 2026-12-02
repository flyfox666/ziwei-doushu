export const metadata = { title: '本地数据说明 · 紫微命盘' };

export default function PrivacyPage() {
  return <main className="reading-history">
    <nav><a href="/">首页</a><a href="/history">本机历史</a></nav>
    <h1>本地数据说明</h1>
    <section className="space-y-5 leading-7">
      <p>出生资料用于在浏览器中排盘。固定报告按校正后的日期、时辰及性别，从本机数据文件中查询。</p>
      <p>发起 AI 解读时，网站会将盘面摘要、相关解读资料和对话发送到你选定的模型服务。服务可以是本机的 Ollama 或 LM Studio，也可以是局域网或云端 API。表单中的姓名与出生地点不加入模型摘要，你在问题中填写的文字会随问题发送。</p>
      <p>点击保存后，解读档案存入这台电脑上的 SQLite 数据库。你可以在本机历史中打开或删除记录。网页在当前浏览器保存主题与本机模型偏好。</p>
    </section>
  </main>;
}
