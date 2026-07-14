import ReactDOM from 'react-dom/client'
import AgentApp from './AgentApp'
import agentCss from './agent.css?inline'

const style = document.createElement('style')
style.dataset.bretAgentStyles = 'true'
style.textContent = agentCss
document.head.appendChild(style)

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <AgentApp />,
)
