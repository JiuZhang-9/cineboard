import { ArrowRight, Check, Compass, ListChecks, X } from '@phosphor-icons/react'
import { nextWorkflowStep, type WorkflowStepState } from '../onboarding'
import '../onboarding.css'

type WorkflowBarProps = {
  steps: WorkflowStepState[]
  onStep: (step: WorkflowStepState) => void
  onNext: () => void
  onOpenGuide: () => void
  onHide: () => void
}

export default function WorkflowBar({
  steps,
  onStep,
  onNext,
  onOpenGuide,
  onHide,
}: WorkflowBarProps) {
  const next = nextWorkflowStep(steps)
  const doneCount = steps.filter((step) => step.done).length

  return (
    <div
      className="workflow-bar"
      data-tour="workflow-bar"
      role="navigation"
      aria-label="拉片流程"
    >
      <div className="workflow-lead" title="拉片流程进度">
        <ListChecks size={14} weight="regular" />
        <span className="workflow-lead-label">拉片流程</span>
        <span className="workflow-lead-count">
          {doneCount}/{steps.length}
        </span>
      </div>

      <ol className="workflow-steps">
        {steps.map((step, index) => {
          const isNext = next?.id === step.id
          const progressText =
            step.progress && step.progress.total > 0
              ? `${step.progress.done}/${step.progress.total}`
              : null
          return (
            <li key={step.id} className="workflow-item">
              <button
                type="button"
                className={`workflow-step${
                  step.done ? ' is-done' : ''
                }${isNext ? ' is-next' : ''}`}
                onClick={() => onStep(step)}
                title={step.hint}
                aria-current={isNext ? 'step' : undefined}
              >
                <span className="workflow-step-mark">
                  {step.done ? (
                    <Check size={10} weight="bold" />
                  ) : (
                    String(step.index).padStart(2, '0')
                  )}
                </span>
                <span className="workflow-step-label">{step.label}</span>
                {progressText && !step.done ? (
                  <span className="workflow-step-progress">{progressText}</span>
                ) : null}
              </button>
              {index < steps.length - 1 ? (
                <span
                  className={`workflow-link${
                    step.done ? ' is-done' : ''
                  }`}
                  aria-hidden="true"
                />
              ) : null}
            </li>
          )
        })}
      </ol>

      <div className="workflow-actions">
        {next ? (
          <button
            type="button"
            className="workflow-next primary-button compact"
            onClick={onNext}
            title={next.hint}
          >
            <span>下一步：{next.actionLabel}</span>
            <ArrowRight size={12} weight="bold" />
          </button>
        ) : (
          <span className="workflow-complete">
            <Check size={11} weight="bold" />
            流程已完成
          </span>
        )}
        <button
          type="button"
          className="icon-action"
          onClick={onOpenGuide}
          title="重播界面引导"
          aria-label="重播界面引导"
        >
          <Compass size={14} weight="regular" />
        </button>
        <button
          type="button"
          className="icon-action"
          onClick={onHide}
          title="隐藏流程条（可在顶栏重新显示）"
          aria-label="隐藏流程条"
        >
          <X size={13} weight="regular" />
        </button>
      </div>
    </div>
  )
}
