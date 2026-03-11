import React from 'react'
import { LegalDocumentScreen } from './LegalDocumentScreen'

interface PrivacyPolicyScreenProps {
  onBack: () => void
}

export const PrivacyPolicyScreen: React.FC<PrivacyPolicyScreenProps> = ({ onBack }) => {
  return (
    <LegalDocumentScreen
      title="隐私政策"
      summary="本政策用于说明 Bret Browser 在账号访问、浏览器能力和 Browser Agent 协作过程中，如何收集、使用、存储与保护您的信息。"
      onBack={onBack}
    >
      <section>
        <h2 className="mb-2 text-base font-semibold">1. 我们收集的信息</h2>
        <p>
          为提供基础服务，我们可能收集您主动提交的账号标识、登录凭证、客户端设置、会话状态以及您在产品内发起的指令内容。为执行浏览器与 Agent 能力，系统还可能处理当前页面文本、目标元素信息、输入动作参数、任务执行结果和必要的错误日志。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">2. 信息的使用方式</h2>
        <p>
          我们使用上述信息完成身份验证、保持登录状态、同步浏览偏好、驱动 Agent 读取页面和执行操作、改进稳定性，以及排查崩溃、权限异常和安全问题。未经您的明确授权，我们不会将这些信息用于与 Bret Browser 核心功能无关的用途。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">3. Browser Agent 与页面数据</h2>
        <p>
          当您主动发起自动化任务时，Browser Agent 可能访问当前活动页面中与任务相关的文本和交互元素。该处理仅用于完成您发起的操作，例如页面理解、点击、输入、表单辅助和结果回传，不代表我们持续监控您的全部浏览行为。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">4. 信息共享与第三方</h2>
        <p>
          某些能力依赖第三方模型服务、认证服务或网站本身。为完成您的请求，必要的数据可能被发送至相应服务提供方处理，例如模型推理请求、身份认证请求或目标网页交互请求。我们会尽量限制共享范围，仅传递完成任务所必需的信息。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">5. 本地存储与安全</h2>
        <p>
          部分数据可能保存在您的本地设备中，例如登录态、窗口布局、浏览器偏好和任务上下文缓存。我们会采取合理的技术与管理措施降低未授权访问风险，但请您同样为设备安全、系统更新和账户保密负责。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">6. 您的选择与控制</h2>
        <p>
          您可以通过退出登录、停止使用 Agent、关闭相关页面或清理本地数据来减少信息处理范围。对于高敏感任务，建议您在发起前确认页面环境、输入内容及第三方站点规则，避免提交不必要的个人或业务数据。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">7. 政策更新</h2>
        <p>
          随着产品能力、部署方式或合规要求调整，我们可能更新本隐私政策。更新后的版本将在产品内展示，并自展示或注明的生效日期起适用。
        </p>
      </section>
    </LegalDocumentScreen>
  )
}
