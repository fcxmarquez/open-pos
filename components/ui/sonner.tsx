"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

// sonner injects its stylesheet outside any cascade layer, so it beats Tailwind
// utilities (in `@layer utilities`) unless they are `!important`. Feeding the
// app's colors into sonner's own variables applies them in every theme.
const toasterStyle = {
  "--normal-bg": "hsl(var(--toast-background))",
  "--normal-bg-hover": "hsl(var(--toast-background))",
  "--normal-border": "hsl(var(--toast-background))",
  "--normal-border-hover": "hsl(var(--muted-foreground))",
  "--normal-text": "white",
} as React.CSSProperties;

const Toaster = ({ style, ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      style={{ ...toasterStyle, ...style }}
      toastOptions={{
        classNames: {
          toast: "group toast group-[.toaster]:shadow-lg!",
          success: "group-[.toaster]:text-success-foreground!",
          error: "group-[.toaster]:text-error-foreground!",
          warning: "group-[.toaster]:text-warning-foreground!",
          info: "group-[.toaster]:text-info-foreground!",
          icon: "group-[.toast]:text-current",
          title: "group-[.toast]:text-current font-medium",
          description: "group-[.toast]:text-white! opacity-90",
          closeButton:
            "hover:bg-(--normal-bg-hover)! hover:border-(--normal-border-hover)!",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
