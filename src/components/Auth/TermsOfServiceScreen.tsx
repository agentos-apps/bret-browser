import React from 'react'
import { LegalDocumentScreen } from './LegalDocumentScreen'

interface TermsOfServiceScreenProps {
  onBack: () => void
}

export const TermsOfServiceScreen: React.FC<TermsOfServiceScreenProps> = ({ onBack }) => {
  return (
    <LegalDocumentScreen
      title="服务条款"
      summary="本条款用于说明您使用 Bret Browser、Bret Shell 以及内置 Browser Agent 相关功能时，双方的权利义务、使用边界与责任范围。"
      onBack={onBack}
    >
      <section>
        <h2 className="mb-2 text-base font-semibold">1. 服务范围</h2>
        <p>
          Bret Browser 是一个基于 Electron 的桌面浏览器壳层，提供标签页管理、页面浏览、账号登录、偏好同步，以及 AI 侧栏驱动的页面阅读、点击、输入和流程辅助能力。您理解并同意，部分功能依赖第三方大模型服务、网站内容和网络环境，实际效果可能随上下文变化。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">2. 账号与访问</h2>
        <p>
          您应对自己的账号、密码和设备访问安全负责，不得冒用他人身份注册或使用本服务。因您主动分享凭证、在不安全环境下登录或未妥善保管本地设备而产生的风险，由您自行承担。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">3. Browser Agent 使用约束</h2>
        <p>
          Bret Browser 的 Agent 能够读取当前页面内容并执行部分 DOM 交互，目的是协助您完成明确授权的浏览任务。您不得利用该能力进行违法违规操作、绕过站点安全限制、批量滥用第三方服务，或在未经授权的情况下采集、提交、传播他人数据。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">4. 用户内容与指令责任</h2>
        <p>
          您输入的提示词、账号信息、网页表单内容、上传数据及触发的自动化操作，均由您自行决定并承担后果。对于因您的指令导致的误操作、错误提交、目标站点封禁、数据覆盖或商业损失，Bret Browser 在适用法律允许范围内不承担额外责任。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">5. 知识产权</h2>
        <p>
          Bret Browser 软件本身及其界面、代码、交互设计、文档与品牌标识归项目方或相应权利人所有。第三方网站内容、模型输出结果和外部服务数据，其权利归原权利人或适用协议约定主体所有。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">6. 服务可用性与变更</h2>
        <p>
          我们可能基于产品迭代、安全修复、兼容性调整或法律合规需要，对功能、接口、可用模型、账号体系和收费方式进行更新、限制、中止或下线。涉及重大变化时，我们会尽量以产品内提示或其他合理方式通知您。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">7. 免责声明</h2>
        <p>
          Browser Agent 与大模型生成能力并非人工专业意见，不能替代法律、医疗、财务、安全或生产环境决策审核。您应在执行敏感操作前自行复核页面状态、输入内容和目标结果，尤其是支付、发布、删除、授权及账号设置类操作。
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">8. 条款生效</h2>
        <p>
          当您登录、注册或继续使用 Bret Browser 时，即视为您已阅读并同意本条款。若您不同意其中任一内容，请停止使用相关服务。
        </p>
      </section>
    </LegalDocumentScreen>
  )
}
