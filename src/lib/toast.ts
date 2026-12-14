import { toast } from 'sonner'
import type { ReactNode } from 'react'

interface LoadingOptions {
  id?: string | number
  description?: ReactNode
}

export const notify = {
  success: (message: ReactNode, description?: ReactNode) => {
    toast.success(message, { description })
  },

  error: (message: ReactNode, description?: ReactNode) => {
    toast.error(message, { description })
  },

  info: (message: ReactNode, description?: ReactNode) => {
    toast.info(message, { description })
  },

  warning: (message: ReactNode, description?: ReactNode) => {
    toast.warning(message, { description })
  },

  loading: (
    message: ReactNode,
    options?: LoadingOptions
  ): string | number => {
    return toast.loading(message, {
      id: options?.id,
      description: options?.description,
    })
  },

  dismiss: (id?: string | number) => {
    toast.dismiss(id)
  },

  promise: <T,>(
    promise: Promise<T>,
    messages: { loading: ReactNode; success: ReactNode; error: ReactNode }
  ) => {
    return toast.promise(promise, messages)
  },

  // ✅ Fixed: Custom ab JSX / ReactNode accept karega
  custom: (message: ReactNode, description?: ReactNode) => {
    toast(message, { description })
  },
}