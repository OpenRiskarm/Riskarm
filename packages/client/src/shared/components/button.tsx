import { LoaderCircle, type LucideIcon } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Link, type LinkProps } from "react-router";
import { focusRingClass } from "./styles";
import { Tooltip } from "./tooltip";

type ButtonVariant = "primary" | "secondary" | "success" | "danger" | "info" | "warning";
/** sm は表やマトリクスの上のツールバー、表の中などに置く h-8、md は h-9 */
type ButtonSize = "sm" | "md";

export interface ButtonStyleOptions {
  /** 省略すると secondary。primary はフォームの送信、ダイアログの確定、一覧の主な操作（1 画面に 1 つ）で指定する */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** primary を透明背景の枠線ボタンにする（secondary は常に枠線だけ） */
  outline?: boolean;
}

// aria-disabled は理由のツールチップを出すためにフォーカスを残した無効状態。
// 押している間は 1px 下げる（動きを減らす設定では下げない）
const layoutStyles = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-bold";
const baseStyles = `${layoutStyles} rounded-sm cursor-pointer transition duration-fast ease-in-out ${focusRingClass} motion-safe:not-aria-disabled:active:translate-y-px disabled:cursor-not-allowed aria-disabled:cursor-not-allowed`;

const dimmedStyles = "disabled:opacity-50 aria-disabled:opacity-50";

const filledStyles: Record<"primary" | "secondary", string> = {
  // 押せない間だけ枠を消す。処理中（aria-busy）は押した直後に枠が消えないよう残す
  primary:
    "bg-surface-hover border border-border-strong disabled:border-transparent aria-disabled:not-aria-busy:border-transparent hover:bg-surface-active active:bg-surface-pressed text-text-primary",
  secondary:
    "bg-transparent border border-border-strong text-text-primary hover:bg-row-hover active:bg-surface-strong",
};

const outlineStyles: Record<ButtonVariant, string> = {
  primary: filledStyles.secondary,
  secondary: filledStyles.secondary,
  success:
    "bg-transparent border border-success text-success-text hover:bg-success hover:text-surface",
  danger: "bg-transparent border border-danger text-danger-text hover:bg-danger hover:text-surface",
  info: "bg-transparent border border-info text-info-text hover:bg-info hover:text-surface",
  warning:
    "bg-transparent border border-warning text-warning-text hover:bg-warning hover:text-surface",
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: "text-sm h-8 px-3",
  md: "text-sm h-9 px-4",
};

const squareSizeStyles: Record<ButtonSize, string> = {
  sm: "size-8",
  md: "size-9",
};

const iconSizeStyles: Record<ButtonSize, string> = {
  sm: "size-4",
  md: "size-4",
};

// 枠の無いアイコンボタンは余白が小さいので、同じ大きさでもアイコンを一回り大きくする
const ghostIconSizeStyles: Record<ButtonSize, string> = {
  sm: "size-4",
  md: "size-5",
};

const ghostBoxStyles = "p-1";
const ghostStyles = `${dimmedStyles} ${ghostBoxStyles} text-text-secondary hover:bg-surface-hover active:bg-surface-active hover:text-text-primary disabled:hover:bg-transparent`;

const variantStyle = ({ variant = "secondary", outline = false }: ButtonStyleOptions): string =>
  (variant === "primary" || variant === "secondary") && !outline
    ? filledStyles[variant]
    : outlineStyles[variant];

/** Button の幅と高さを決める class とアイコンの大きさ。読み込み中のスケルトンを Button と同じ大きさにするときに使う */
export const buttonBoxClasses = (size: ButtonSize) => ({
  box: `${layoutStyles} border ${sizeStyles[size]}`,
  icon: iconSizeStyles[size],
});

/** 枠の無い IconButton の幅と高さを決める class とアイコンの大きさ。buttonBoxClasses と同じくスケルトンに使う */
export const iconButtonBoxClasses = (size: ButtonSize) => ({
  box: `${layoutStyles} ${ghostBoxStyles}`,
  icon: ghostIconSizeStyles[size],
});

/** `<Link>` をボタンの見た目にするときにも使う */
export const buttonClass = (options: ButtonStyleOptions = {}): string =>
  `${baseStyles} ${dimmedStyles} ${variantStyle(options)} ${sizeStyles[options.size ?? "md"]}`;

/** aria-keyshortcuts のキー名を、画面のキー操作の説明と同じ短い表記で示す */
const SHORTCUT_LABELS: Record<string, string> = { Escape: "Esc" };

interface PressableProps extends React.ComponentProps<"button"> {
  styleClass: string;
  icon?: LucideIcon;
  iconClass: string;
  /** 処理中。スピナーを出し、aria-busy を付けて押せなくする */
  pending?: boolean;
  /** 押せない理由。フォーカスは残したまま押せなくし、理由をツールチップで示す */
  disabledReason?: string;
  /** aria-keyshortcuts があれば、そのキーを添えて示す */
  tooltip?: string;
  hasTooltip: boolean;
}

const Pressable: React.FC<PressableProps> = ({
  styleClass,
  icon: Icon,
  iconClass,
  pending = false,
  disabledReason,
  tooltip,
  hasTooltip,
  className = "",
  type = "button",
  onClick,
  onPointerDown,
  onKeyDown,
  children,
  ...props
}) => {
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const blocked = pending || disabledReason !== undefined;
  const shortcut = props["aria-keyshortcuts"];
  const tooltipContent =
    disabledReason ??
    (tooltip && shortcut ? `${tooltip} (${SHORTCUT_LABELS[shortcut] ?? shortcut})` : tooltip);
  // 内容が無くなると Tooltip は閉じた通知をしないので、次に理由が付いたとき勝手に開かないよう戻す
  if (tooltipOpen && !tooltipContent) setTooltipOpen(false);
  const button = (
    <button
      type={type}
      aria-disabled={blocked || undefined}
      aria-busy={pending || undefined}
      className={`${styleClass} ${className}`}
      // MenuTrigger などに包まれたときに渡る開閉の処理も、押せない間は呼ばない。
      // Radix のツールチップは pointerdown で閉じるので、押せない理由を見せるために既定動作も止める
      onPointerDown={(event) => {
        if (blocked) {
          event.preventDefault();
          return;
        }
        onPointerDown?.(event);
      }}
      onKeyDown={(event) => {
        if (!blocked) onKeyDown?.(event);
      }}
      onClick={(event) => {
        // フォーム内の Enter による暗黙の送信も、このクリックを取り消せば止まる
        if (blocked) {
          event.preventDefault();
          // hover も focus も無いタッチ操作では、押したときにしか理由を見せられない
          if (disabledReason !== undefined) setTooltipOpen(true);
          return;
        }
        onClick?.(event);
      }}
      {...props}
      // ツールチップがアクセシブルネーム（と aria-keyshortcuts）の繰り返しなら、説明として二重に読み上げさせない。
      // 押せない理由は説明として残す
      {...(disabledReason === undefined &&
        tooltip === props["aria-label"] && {
          "aria-describedby": props["aria-describedby"],
        })}
    >
      {pending ? (
        <LoaderCircle className={`${iconClass} shrink-0 animate-spin`} aria-hidden="true" />
      ) : (
        Icon && <Icon className={`${iconClass} shrink-0`} aria-hidden="true" />
      )}
      {children}
    </button>
  );
  // disabledReason を受け取るボタンは、理由が無い間もツールチップで包んだままにする。
  // 包む・包まないを切り替えると button が作り直され、フォーカスが外れる
  return hasTooltip ? (
    <Tooltip
      content={tooltipContent}
      open={tooltipOpen}
      onOpenChange={setTooltipOpen}
      // 補足と同じ文字（data-tooltip-label）が見えている間は出さない。押せない理由は出す
      hideWhenLabelShown={disabledReason === undefined}
    >
      {button}
    </Tooltip>
  ) : (
    button
  );
};

export interface ButtonProps
  extends Omit<React.ComponentProps<"button">, "children">,
    ButtonStyleOptions {
  children?: React.ReactNode;
  icon?: LucideIcon;
  pending?: boolean;
  disabledReason?: string;
  /** hover と focus で出す補足。押せない間は disabledReason を優先する */
  tooltip?: string;
}

export const Button: React.FC<ButtonProps> = ({ variant, size = "md", outline, ...props }) => (
  <Pressable
    styleClass={buttonClass({ variant, size, outline })}
    iconClass={iconSizeStyles[size]}
    hasTooltip={"disabledReason" in props || "tooltip" in props}
    {...props}
  />
);

export interface IconButtonProps
  extends Omit<React.ComponentProps<"button">, "children" | "aria-label"> {
  icon: LucideIcon;
  /** アクセシブルネームとツールチップに使う */
  label: string;
  /** 省略すると枠も背景も無い控えめなボタンになる */
  variant?: ButtonVariant;
  outline?: boolean;
  size?: ButtonSize;
  pending?: boolean;
  disabledReason?: string;
  /** 同じ操作のキー。ツールチップに添えて示し、aria-keyshortcuts でも伝える */
  shortcut?: string;
}

export const IconButton: React.FC<IconButtonProps> = ({
  label,
  variant,
  outline,
  size = variant ? "md" : "sm",
  shortcut,
  ...props
}) => (
  <Pressable
    aria-label={label}
    aria-keyshortcuts={shortcut}
    tooltip={label}
    hasTooltip
    styleClass={
      variant
        ? `${baseStyles} ${dimmedStyles} ${variantStyle({ variant, outline })} ${squareSizeStyles[size]}`
        : `${baseStyles} ${ghostStyles}`
    }
    iconClass={variant ? iconSizeStyles[size] : ghostIconSizeStyles[size]}
    {...props}
  />
);

/** アイコンだけで画面を移動する操作。見た目は枠の無い IconButton と揃える */
export const IconButtonLink: React.FC<
  Omit<LinkProps, "children"> & { icon: LucideIcon; label: string }
> = ({ icon: Icon, label, className = "", ...props }) => (
  <Tooltip content={label}>
    <Link
      aria-label={label}
      className={`${baseStyles} ${ghostStyles} ${className}`}
      {...props}
      // ツールチップはアクセシブルネームと同じ文なので、説明として二重に読み上げさせない
      aria-describedby={props["aria-describedby"]}
    >
      <Icon className={`${ghostIconSizeStyles.sm} shrink-0`} aria-hidden="true" />
    </Link>
  </Tooltip>
);

interface ButtonLinkProps extends LinkProps, ButtonStyleOptions {
  icon?: LucideIcon;
}

/** 画面を移動する操作。見た目は Button と揃える */
export const ButtonLink: React.FC<ButtonLinkProps> = ({
  icon: Icon,
  variant,
  size = "md",
  outline,
  className = "",
  children,
  ...props
}) => (
  <Link className={`${buttonClass({ variant, size, outline })} ${className}`} {...props}>
    {Icon && <Icon className={`${iconSizeStyles[size]} shrink-0`} aria-hidden="true" />}
    {children}
  </Link>
);
