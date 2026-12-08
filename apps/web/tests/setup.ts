import '@testing-library/jest-dom'
import { vi } from 'vitest'

// 所有共享交互原语底层都是 Mantine，单测统一提供 Provider；
// 业务测试仍可传自己的 wrapper，此时 Provider 由该 wrapper 负责。
vi.mock('@testing-library/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@testing-library/react')>()
  const React = await import('react')
  const { MantineProvider, createTheme } = await import('@mantine/core')
  const theme = createTheme({})
  const Provider = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(MantineProvider, { theme }, children)
  return {
    ...actual,
    render: (ui: React.ReactNode, options?: Parameters<typeof actual.render>[1]) =>
      actual.render(ui, { ...options, wrapper: options?.wrapper ?? Provider }),
    renderHook: (
      hook: Parameters<typeof actual.renderHook>[0],
      options?: Parameters<typeof actual.renderHook>[1],
    ) => actual.renderHook(hook, { ...options, wrapper: options?.wrapper ?? Provider }),
  }
})

// Mock matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})

// Mock ResizeObserver
class ResizeObserverMock {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}

Object.defineProperty(window, 'ResizeObserver', {
  writable: true,
  value: ResizeObserverMock,
})

// Mock IntersectionObserver
class IntersectionObserverMock {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}

Object.defineProperty(window, 'IntersectionObserver', {
  writable: true,
  value: IntersectionObserverMock,
})

// Mock scrollTo
Object.defineProperty(window, 'scrollTo', {
  writable: true,
  value: vi.fn(),
})

// 全局超时设置
vi.setConfig({ testTimeout: 10000 })
