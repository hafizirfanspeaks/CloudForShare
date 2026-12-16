import { useEffect, useState, useRef, useCallback, useMemo, type FormEvent } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import {
  Loader2, Copy, Check, Link as LinkIcon, Users, Zap, QrCode, Settings,
  Image as ImageIcon, Package, Printer, ImageDown, Trash2,
  Clipboard, GraduationCap, X, ArrowLeft, Plus, LogOut, PenTool, FileText,
  Maximize2, Minimize2, Sparkles, Hand, MousePointer2
} from 'lucide-react'
import { Excalidraw } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import SEO from '@/components/seo/SEO'
import Button from '@/components/common/Button'
import BoardFileCard from '@/components/board/BoardFileCard'
import BoardUpload from '@/components/board/BoardUpload'
import BoardPasswordPrompt from '@/components/board/BoardPasswordPrompt'
import BoardSettings from '@/components/board/BoardSettings'
import FileSearchBar, { type FileFilter } from '@/components/board/FileSearchBar'
import OnboardingTour from '@/components/board/OnboardingTour'
import QRCodeDisplay from '@/components/share/QRCodeDisplay'
import { SkeletonBoardPage } from '@/components/common/Skeleton'
import { supabase } from '@/lib/supabase/client'
import {
  createBoard, getBoardBySlug, getOrCreateBoard, updateBoardText,
  updateBoardCanvas, uploadBoardFile, isSlugAvailable,
} from '@/lib/supabase/board'
import type { BoardWithFiles, BoardFile } from '@/types/board'
import { formatDateTime } from '@/lib/utils/date'
import { notify } from '@/lib/toast'
import { cn } from '@/lib/utils/cn'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { useBoardView } from '@/hooks/useBoardView'
import { downloadAllAsZip, filterFileByType } from '@/lib/utils/zipDownload'
import { downloadElementAsImage } from '@/lib/utils/copyAsImage'
import { getNetworkSlug } from '@/lib/utils/network'

const TEXT_SAVE_DELAY = 800

interface BoardProps {
  forceNew?: boolean
}

export default function Board({ forceNew }: BoardProps = {}) {
  const { slug } = useParams<{ slug?: string }>()
  const navigate = useNavigate()

  const [board, setBoard] = useState<BoardWithFiles | null>(null)
  const [files, setFiles] = useState<BoardFile[]>([])
  const [text, setText] = useState('')
  const [canvasData, setCanvasData] = useState<string | null>(null)

  // Tabs state: 'text' ya 'draw'
  const [activeTab, setActiveTab] = useState<'text' | 'draw'>('text')

  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const [showQR, setShowQR] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [zipping, setZipping] = useState(false)

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<FileFilter>('all')
  const [textCopied, setTextCopied] = useState(false)

  // Join Class State
  const [joinId, setJoinId] = useState('')
  const [joining, setJoining] = useState(false)

  // Whiteboard scroll & fullscreen controls (Default: Page Scroll ON)
  const [pageScrollMode, setPageScrollMode] = useState(true)
  const [isCanvasFullscreen, setIsCanvasFullscreen] = useState(false)

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const canvasSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const textRef = useRef(text)
  const dragCounter = useRef(0)
  const boardRef = useRef<HTMLDivElement>(null)
  const canvasContainerRef = useRef<HTMLDivElement>(null)

  textRef.current = text
  useBoardView(board?.id || null)

  const isClassBoard = Boolean(slug && !slug.startsWith('network-') && slug !== 'public')

  useEffect(() => {
    setJoining(false)
    setJoinId('')
  }, [slug])

  // ✅ Fullscreen hone par Escape key se default screen par wapas aayein
  useEffect(() => {
    if (!isCanvasFullscreen) return
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCanvasFullscreen(false)
      }
    }
    window.addEventListener('keydown', handleEsc, true)
    return () => window.removeEventListener('keydown', handleEsc, true)
  }, [isCanvasFullscreen])

  const filteredFiles = useMemo(() => {
    let result = files
    if (filter !== 'all') {
      result = result.filter((f) => filterFileByType(f, filter))
    }
    if (search.trim()) {
      const query = search.toLowerCase().trim()
      result = result.filter((f) => f.name.toLowerCase().includes(query))
    }
    return result
  }, [files, filter, search])

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setError('')

      if (forceNew) {
        const { board: newBoard, error: createError } = await createBoard()
        if (cancelled) return
        if (createError || !newBoard) {
          setError(createError || 'Failed to create board')
          notify.error('Failed to create board', createError || undefined)
          setLoading(false)
          return
        }
        navigate(`/b/${newBoard.slug}`, { replace: true })
        return
      }

      if (!slug) {
        const networkSlug = await getNetworkSlug()
        const { board: mainBoard, error: mainError } = await getOrCreateBoard(networkSlug)
        if (cancelled) return
        if (mainError || !mainBoard) {
          setError(mainError || 'Failed to load network board')
          notify.error('Failed to load board', mainError || undefined)
          setLoading(false)
          return
        }
        setBoard({ ...mainBoard, board_files: [] })
        setFiles([])
        setText(mainBoard.text_content || '')
        setCanvasData((mainBoard as any).canvas_data || null)
        setUnlocked(true)
        setLoading(false)
        return
      }

      const { board: data, error: fetchError } = await getBoardBySlug(slug)
      if (cancelled) return

      if (fetchError || !data) {
        setError('Class not found. Please check the ID.')
        notify.error('Class not found', 'Make sure you have the correct Class ID.')
        setLoading(false)
        return
      }

      if (slug !== 'public' && data.expires_at && new Date(data.expires_at) < new Date()) {
        setError('This board has expired')
        notify.error('Board expired', 'This board is no longer available')
        setLoading(false)
        return
      }

      setBoard(data)
      setFiles(data.board_files || [])
      setText(data.text_content || '')
      setCanvasData((data as any).canvas_data || null)
      setUnlocked(!data.password_hash)
      setLoading(false)
    }

    load()
    return () => { cancelled = true }
  }, [slug, forceNew, navigate])

  useEffect(() => {
    if (!board || !unlocked) return

    const channel = supabase
      .channel(`board-${board.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'boards', filter: `id=eq.${board.id}` }, (payload) => {
        const newText = (payload.new as any).text_content || ''
        const newCanvas = (payload.new as any).canvas_data || null

        setText((prevText) => (newText !== prevText ? newText : prevText))
        setCanvasData((prevCanvas) => (newCanvas !== prevCanvas ? newCanvas : prevCanvas))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'board_files', filter: `board_id=eq.${board.id}` }, (payload) => {
        const newFile = payload.new as BoardFile
        setFiles((prev) => {
          if (prev.some((f) => f.id === newFile.id)) return prev
          return [...prev, newFile]
        })
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'board_files' }, (payload) => {
        const oldFile = payload.old as BoardFile
        setFiles((prev) => prev.filter((f) => f.id !== oldFile.id))
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [board, unlocked])

  // ✅ Whiteboard Scroll Fix: Native capture listener + manual page scroll
  useEffect(() => {
    if (activeTab !== 'draw' || !pageScrollMode || isCanvasFullscreen) return
    const el = canvasContainerRef.current
    if (!el) return

    const handleWheelCapture = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return

      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()

      window.scrollBy({
        top: e.deltaY,
        left: 0,
        behavior: 'auto',
      })
    }

    el.addEventListener('wheel', handleWheelCapture, { capture: true, passive: false })
    return () => {
      el.removeEventListener('wheel', handleWheelCapture, { capture: true })
    }
  }, [activeTab, pageScrollMode, isCanvasFullscreen])

  const handleTextChange = useCallback((value: string) => {
    setText(value)
    if (!board) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    setSaving(true)
    saveTimer.current = setTimeout(async () => {
      await updateBoardText(board.id, value)
      setSaving(false)
      setLastSaved(new Date())
    }, TEXT_SAVE_DELAY)
  }, [board])

  const handleCanvasChange = useCallback((elements: readonly any[], appState: any) => {
    if (!board) return
    if (canvasSaveTimer.current) clearTimeout(canvasSaveTimer.current)
    setSaving(true)

    canvasSaveTimer.current = setTimeout(async () => {
      const data = JSON.stringify({ elements, appState })
      await updateBoardCanvas(board.id, data)
      setSaving(false)
      setLastSaved(new Date())
    }, 1000)
  }, [board])

  // --- Text Tools ---
  const handleCopyText = async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setTextCopied(true)
      notify.success('Text copied!')
      setTimeout(() => setTextCopied(false), 2000)
    } catch { notify.error('Failed to copy text') }
  }

  const handlePasteText = async () => {
    try {
      const clipboardText = await navigator.clipboard.readText()
      if (clipboardText) {
        const newText = text ? `${text}\n${clipboardText}` : clipboardText
        handleTextChange(newText)
        notify.success('Pasted from clipboard')
      }
    } catch { notify.error('Permission denied', 'Please allow clipboard access') }
  }

  const handleClearText = () => {
    if (!text) return
    handleTextChange('')
    notify.success('Text cleared')
  }

  // --- Join & Leave Class ---
  const handleJoinClass = async (e?: FormEvent) => {
    if (e) e.preventDefault()
    if (!joinId.trim()) return
    const cleanId = joinId.trim().toLowerCase().replace(/\s+/g, '-')
    setJoining(true)
    const available = await isSlugAvailable(cleanId)
    if (available) {
      notify.error('Class not found', 'Please check the Class ID and try again.')
      setJoining(false)
      return
    }
    navigate(`/b/${cleanId}`)
    setJoining(false)
  }

  const handleLeaveClass = () => {
    notify.custom(
      <div className="flex items-start gap-3">
        <div className="size-8 rounded-full bg-red-100 dark:bg-red-900/50 flex items-center justify-center shrink-0">
          <LogOut className="size-4 text-red-600 dark:text-red-400" />
        </div>
        <div>
          <p className="font-bold text-gray-900 dark:text-white">You left the class</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            You are no longer in class <strong className="text-gray-700 dark:text-gray-300">{board?.slug}</strong>
          </p>
        </div>
      </div>
    )
    navigate('/')
  }

  const handleFiles = useCallback(async (filesToUpload: File[]) => {
    if (!board || uploading) return
    setUploading(true)
    const toastId = notify.loading(`Uploading ${filesToUpload.length} file(s)...`)
    let successCount = 0
    for (const file of filesToUpload) {
      const { error: uploadError } = await uploadBoardFile(board.id, file)
      if (!uploadError) successCount++
    }
    notify.dismiss(toastId)
    setUploading(false)
    if (successCount > 0) notify.success(`${successCount} file(s) uploaded`)
  }, [board, uploading])

  useEffect(() => {
    if (!board || !unlocked) return
    const handlePaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement
      if (target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT' || target?.tagName === 'CANVAS') return
      const items = e.clipboardData?.items
      if (!items) return
      const filesToUpload: File[] = []
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.kind === 'file') {
          const file = item.getAsFile()
          if (file) {
            const timestamp = new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')
            const ext = file.type.split('/')[1] || 'png'
            filesToUpload.push(new File([file], `pasted-${timestamp}.${ext}`, { type: file.type }))
          }
        }
      }
      if (filesToUpload.length > 0) {
        e.preventDefault()
        await handleFiles(filesToUpload)
      }
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [board, unlocked, handleFiles])

  useEffect(() => {
    if (!board || !unlocked) return
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault()
      dragCounter.current++
      if (e.dataTransfer?.types?.includes('Files')) setDragging(true)
    }
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault()
      dragCounter.current--
      if (dragCounter.current === 0) setDragging(false)
    }
    const onDragOver = (e: DragEvent) => { e.preventDefault() }
    const onDrop = async (e: DragEvent) => {
      e.preventDefault()
      dragCounter.current = 0
      setDragging(false)
      const droppedFiles = e.dataTransfer?.files
      if (!droppedFiles || droppedFiles.length === 0) return
      await handleFiles(Array.from(droppedFiles))
    }
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [board, unlocked, handleFiles])

  const handleCopy = useCallback(async () => {
    const url = board?.slug.startsWith('network-') || board?.slug === 'public'
      ? `${window.location.origin}/`
      : `${window.location.origin}/b/${board?.slug}`
    await navigator.clipboard.writeText(url)
    setCopied(true)
    notify.success('Link copied!', 'Share it with anyone')
    setTimeout(() => setCopied(false), 2000)
  }, [board])

  const handleDownloadZip = useCallback(async () => {
    if (!board || files.length === 0 || zipping) return
    setZipping(true)
    const toastId = notify.loading(`Preparing ${files.length} files...`)

    const { success, error: zipError } = await downloadAllAsZip(files, board.slug, (progress) => {
      notify.loading(`Downloading ${progress.current}/${progress.total}: ${progress.fileName}`, { id: toastId })
    })

    notify.dismiss(toastId)
    setZipping(false)
    if (success) notify.success('ZIP downloaded!')
    else notify.error('Download failed', zipError || undefined)
  }, [board, files, zipping])

  const handlePrint = useCallback(() => { window.print() }, [])

  const handleCopyAsImage = useCallback(async () => {
    if (!boardRef.current || !board) return
    const toastId = notify.loading('Generating image...')
    const { success, error } = await downloadElementAsImage(
      boardRef.current,
      `cloudforshare-${board.slug}-${Date.now()}.png`,
      { backgroundColor: document.documentElement.classList.contains('dark') ? '#030712' : '#ffffff' }
    )
    notify.dismiss(toastId)
    if (success) notify.success('Image downloaded!', 'Board saved as PNG')
    else notify.error('Failed to generate image', error || undefined)
  }, [board])

  useKeyboardShortcuts([
    { key: 'k', ctrl: true, handler: () => { const s = document.querySelector<HTMLInputElement>('input[placeholder*="Search files"]'); s?.focus(); s?.select(); } },
    { key: 'q', ctrl: true, handler: () => setShowQR((v) => !v) },
    { key: 'e', ctrl: true, shift: true, handler: () => setShowSettings(true) },
    { key: 'd', ctrl: true, shift: true, handler: () => handleDownloadZip() },
    { key: 'Escape', handler: () => { setShowQR(false); setShowSettings(false); setIsCanvasFullscreen(false); } },
  ])

  if (loading) return <><SEO title="Loading..." noindex /><SkeletonBoardPage /></>

  if (error && !board) {
    return (
      <div className="container-custom py-16 text-center">
        <div className="max-w-md mx-auto">
          <div className="size-20 rounded-3xl bg-red-50 dark:bg-red-950/40 flex items-center justify-center mx-auto mb-6">
            <X className="size-10 text-red-500" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
            {error.includes('expired') ? 'Board Expired' : 'Class Not Found'}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mb-8">{error}</p>
          <Button onClick={() => navigate('/')} leftIcon={<ArrowLeft className="size-4" />}>Go Back Home</Button>
        </div>
      </div>
    )
  }

  if (!board) return null
  if (!unlocked && board.password_hash) return <BoardPasswordPrompt board={board} onUnlock={() => setUnlocked(true)} />

  const shareUrl = board.slug.startsWith('network-') || board.slug === 'public'
    ? `${window.location.origin}/`
    : `${window.location.origin}/b/${board.slug}`

  // Parse Canvas Data safely
  let parsedCanvasData = null
  try {
    if (canvasData) {
      const parsed = JSON.parse(canvasData)
      parsedCanvasData = {
        elements: parsed.elements || [],
        appState: { ...parsed.appState, collaborators: new Map() }
      }
    }
  } catch (e) {
    console.error('Failed to parse canvas data', e)
  }

  return (
    <>
      <SEO title={isClassBoard ? `Class ${board.slug} — CloudForShare` : 'Live Board'} url={`/b/${board.slug}`} noindex />
      <OnboardingTour />

      {dragging && (
        <div className="fixed inset-0 z-100 bg-brand-500/20 dark:bg-brand-500/30 backdrop-blur-sm flex items-center justify-center pointer-events-none animate-fade-in">
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border-2 border-dashed border-brand-500 p-8 flex flex-col items-center">
            <ImageIcon className="size-8 text-brand-600 dark:text-brand-400 mb-4" />
            <p className="text-lg font-bold text-gray-900 dark:text-white">Drop files to upload</p>
          </div>
        </div>
      )}

      {showSettings && board && (
        <BoardSettings
          board={board}
          onClose={() => setShowSettings(false)}
          onUpdated={(updates) => setBoard((prev) => (prev ? { ...prev, ...updates } : prev))}
        />
      )}

      {/* ✅ Page Wrapper: horizontal overflow fix + smooth scroll */}
      <div className="w-full overflow-x-hidden scroll-smooth">
        <div className="container-custom py-5 md:py-8" ref={boardRef}>
          <div className="max-w-5xl mx-auto space-y-4">

            {/* ✅ PROFESSIONAL TOP HEADING + Utility Buttons (Compact) */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-200 dark:border-gray-800">
              <div className="flex items-center gap-3.5">
                <div className="size-11 rounded-2xl bg-linear-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shrink-0">
                  {isClassBoard ? <GraduationCap className="size-5" /> : <Sparkles className="size-5" />}
                </div>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white">
                      {isClassBoard ? 'Class Workspace' : 'CloudForShare Board'}
                    </h1>
                    {isClassBoard && (
                      <span className="px-3 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                        {board.slug}
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                    Live collaborative text board, whiteboard & file sharing workspace
                  </p>
                </div>
              </div>

              {/* Status Pills + Utility */}
              <div className="flex flex-wrap items-center gap-1.5 no-print">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                  Live Sync
                </div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-100 dark:bg-gray-800 text-xs font-medium text-gray-700 dark:text-gray-300">
                  <Users className="size-3.5" />
                  {files.length} files
                </div>
                {saving ? (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-700 dark:text-amber-400">
                    <Loader2 className="size-3 animate-spin" /> Saving...
                  </div>
                ) : lastSaved ? (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-50 dark:bg-green-950/30 text-xs font-medium text-green-700 dark:text-green-400">
                    <Check className="size-3" /> Saved
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={handleCopyAsImage}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  title="Save image"
                >
                  <ImageDown className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  title="Print"
                >
                  <Printer className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  title="Settings"
                >
                  <Settings className="size-3.5" />
                </button>
              </div>
            </div>

            {/* Class Banner OR Join Class Bar */}
            {isClassBoard ? (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-linear-to-r from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/40 border border-blue-200 dark:border-blue-900 shadow-sm no-print">
                <div className="flex items-center gap-2.5">
                  <div className="size-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                    <GraduationCap className="size-4" />
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="text-xs text-blue-600 dark:text-blue-400 font-semibold uppercase">Active Class:</p>
                    <p className="text-sm font-bold text-gray-900 dark:text-white uppercase">{board.slug}</p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLeaveClass}
                  className="bg-white dark:bg-gray-900 text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300 dark:border-red-900/50 dark:hover:bg-red-950/30"
                  leftIcon={<X className="size-4" />}
                >
                  Leave Class
                </Button>
              </div>
            ) : (
              <div className="flex flex-col md:flex-row items-center gap-2.5 p-2.5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm no-print">
                <form onSubmit={handleJoinClass} className="flex items-center gap-2 flex-1 w-full">
                  <div className="flex-1 relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 size-7 rounded-md bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center pointer-events-none">
                      <GraduationCap className="size-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <input
                      type="text"
                      value={joinId}
                      onChange={(e) => setJoinId(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                      placeholder="Enter Class ID..."
                      className="w-full h-10 pl-12 pr-10 text-sm bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    />
                    {joinId && (
                      <button
                        type="button"
                        onClick={() => setJoinId('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 size-6 rounded-md flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <Button type="submit" size="sm" disabled={!joinId.trim() || joining} loading={joining} className="shrink-0 rounded-xl px-5 h-10">
                    Join
                  </Button>
                </form>
                <div className="hidden md:flex items-center text-xs font-bold text-gray-400 px-1 uppercase tracking-wider">OR</div>
                <Link to="/new" className="w-full md:w-auto shrink-0">
                  <Button
                    size="sm"
                    className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm hover:shadow-md border border-emerald-500 active:scale-95 transition-all duration-200 cursor-pointer h-10 px-5"
                    leftIcon={<Plus className="size-4" />}
                  >
                    Create New Class
                  </Button>
                </Link>
              </div>
            )}

            {/* ✅ SINGLE HORIZONTAL BAR: Tabs Left + QR & Copy Link Right (Opar jagah khali) */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 dark:border-gray-800 pb-3 no-print">
              {/* Left: Tabs */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActiveTab('text')}
                  className={cn(
                    'flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl transition-all cursor-pointer',
                    activeTab === 'text'
                      ? 'bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-400 shadow-xs'
                      : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                  )}
                >
                  <FileText className="size-4" /> Text Board
                </button>
                <button
                  onClick={() => setActiveTab('draw')}
                  className={cn(
                    'flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl transition-all cursor-pointer',
                    activeTab === 'draw'
                      ? 'bg-purple-50 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 shadow-xs'
                      : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                  )}
                >
                  <PenTool className="size-4" /> Whiteboard
                </button>

                {/* Whiteboard Scroll/Fullscreen Controls inline after tabs if draw active */}
                {activeTab === 'draw' && (
                  <div className="hidden lg:flex items-center gap-1.5 ml-2 pl-2 border-l border-gray-200 dark:border-gray-800">
                    <button
                      type="button"
                      onClick={() => setPageScrollMode((v) => !v)}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer',
                        pageScrollMode
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
                      )}
                      title="ON: Mouse wheel scrolls page. OFF: Canvas zoom/pan."
                    >
                      {pageScrollMode ? <Hand className="size-3.5" /> : <MousePointer2 className="size-3.5" />}
                      {pageScrollMode ? 'Page Scroll: ON' : 'Canvas Zoom/Pan'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsCanvasFullscreen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                    >
                      {isCanvasFullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                      {isCanvasFullscreen ? 'Exit' : 'Fullscreen'}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Side: Compact URL + Horizontal QR & Copy Link Buttons + Floating QR Popover */}
              <div className="relative flex items-center gap-2 ml-auto">
                {/* Compact URL Pill */}
                <div className="hidden md:flex items-center gap-1.5 h-10 px-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 max-w-[240px] lg:max-w-[280px]">
                  <LinkIcon className="size-3.5 text-gray-400 shrink-0" />
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="bg-transparent text-xs text-gray-600 dark:text-gray-300 font-mono focus:outline-none min-w-0 cursor-pointer truncate"
                  />
                </div>

                {/* Horizontal QR Button */}
                <button
                  type="button"
                  onClick={() => setShowQR((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl font-bold text-xs sm:text-sm transition-all duration-150 shrink-0 cursor-pointer active:scale-95 shadow-sm',
                    showQR
                      ? 'bg-purple-700 text-white shadow-md'
                      : 'bg-linear-to-r from-purple-500 to-pink-500 hover:brightness-105 text-white'
                  )}
                  title="Show QR code"
                >
                  <QrCode className="size-4 shrink-0" strokeWidth={2.5} />
                  <span>QR</span>
                </button>

                {/* Horizontal Copy Link Button */}
                <button
                  type="button"
                  onClick={handleCopy}
                  className={cn(
                    'inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl font-bold text-xs sm:text-sm transition-all duration-150 shrink-0 cursor-pointer active:scale-95 shadow-sm',
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  )}
                  title="Copy share link"
                >
                  {copied ? <Check className="size-4" strokeWidth={2.5} /> : <Copy className="size-4" strokeWidth={2.5} />}
                  <span>{copied ? 'Copied!' : 'Copy link'}</span>
                </button>

                {/* ✅ FLOATING QR POPOVER ON RIGHT SIDE (Content ko neeche nahi dhakelta) */}
                {showQR && (
                  <div className="absolute right-0 top-12 z-50 p-4 rounded-2xl bg-white dark:bg-gray-900 border-2 border-purple-200 dark:border-purple-800 shadow-2xl flex flex-col items-center animate-fade-in w-[280px]">
                    <button
                      type="button"
                      onClick={() => setShowQR(false)}
                      className="absolute top-2.5 right-2.5 size-7 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-500 hover:text-gray-800 dark:hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="size-4" />
                    </button>
                    <div className="mb-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-100 dark:bg-purple-900/50 text-xs font-bold text-purple-700 dark:text-purple-300">
                      <QrCode className="size-3.5" /> Scan QR Code
                    </div>
                    <div className="p-3 bg-white rounded-xl shadow-inner border border-gray-100">
                      <QRCodeDisplay value={shareUrl} size={210} />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Mobile/LG Whiteboard Controls Row (only if draw active on smaller screens) */}
            {activeTab === 'draw' && (
              <div className="flex lg:hidden items-center justify-end gap-2 no-print">
                <button
                  type="button"
                  onClick={() => setPageScrollMode((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer',
                    pageScrollMode
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
                  )}
                >
                  {pageScrollMode ? <Hand className="size-3.5" /> : <MousePointer2 className="size-3.5" />}
                  {pageScrollMode ? 'Page Scroll: ON' : 'Canvas Zoom/Pan'}
                </button>

                <button
                  type="button"
                  onClick={() => setIsCanvasFullscreen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                >
                  {isCanvasFullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                  {isCanvasFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                </button>
              </div>
            )}

            {/* ✅ CONDITIONAL RENDERING: Excalidraw VS Text Area */}
            {activeTab === 'text' ? (
              <div className="space-y-4 animate-fade-in">
                <div className="flex items-start gap-2 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 no-print">
                  <Zap className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-blue-800 dark:text-blue-300 leading-relaxed">
                    <strong>Live board.</strong> Type below, drag & drop files anywhere, or{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/50 font-mono text-[10px]">Ctrl+V</kbd>{' '}
                    to paste images.
                  </div>
                </div>

                {/* ✅ PROFESSIONAL TEXT EDITOR CARD (Toolbar alag row mein, text kabhi chhupega nahi) */}
                <div className="rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-xs overflow-hidden focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100 dark:focus-within:ring-brand-900/30 transition-all">
                  {/* Dedicated Top Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-gray-50/90 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-800">
                    <div className="flex items-center gap-2 text-xs font-semibold text-gray-600 dark:text-gray-300">
                      <FileText className="size-4 text-brand-600 dark:text-brand-400" />
                      <span>Live Text Editor</span>
                      <span className="text-gray-400 dark:text-gray-500 font-normal hidden sm:inline">
                        • {text.length} characters
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleCopyText}
                        disabled={!text}
                        className={cn(
                          'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border',
                          textCopied
                            ? 'bg-green-100 text-green-700 border-green-200 dark:bg-green-950/50 dark:text-green-300 dark:border-green-900'
                            : 'bg-white text-brand-600 border-gray-200 hover:bg-brand-50 dark:bg-gray-900 dark:text-brand-400 dark:border-gray-700 dark:hover:bg-gray-800 disabled:opacity-50'
                        )}
                        title="Copy text"
                      >
                        {textCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        <span>{textCopied ? 'Copied!' : 'Copy'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePasteText}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-gray-700 border border-gray-200 hover:bg-gray-100 dark:bg-gray-900 dark:text-gray-200 dark:border-gray-700 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                        title="Paste from clipboard"
                      >
                        <Clipboard className="size-3.5" />
                        <span>Paste</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleClearText}
                        disabled={!text}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-400 dark:border-red-900 disabled:opacity-50 transition-colors cursor-pointer"
                        title="Clear all text"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>

                  {/* Clean Textarea Below Toolbar */}
                  <textarea
                    value={text}
                    onChange={(e) => handleTextChange(e.target.value)}
                    placeholder="Type or paste anything here... it saves automatically."
                    className="w-full min-h-[320px] max-h-[65vh] overflow-y-auto p-4 md:p-6 text-base text-gray-900 dark:text-white bg-transparent resize-y focus:outline-none font-mono leading-relaxed break-words whitespace-pre-wrap placeholder:text-gray-400 dark:placeholder:text-gray-500"
                    spellCheck={false}
                  />
                </div>

                <div className="no-print">
                  <BoardUpload onFiles={handleFiles} uploading={uploading} />
                </div>

                {files.length > 0 && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                        Shared files ({files.length})
                      </h3>
                      <div className="no-print">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleDownloadZip}
                          loading={zipping}
                          disabled={zipping || files.length === 0}
                          leftIcon={!zipping ? <Package className="size-3.5" /> : undefined}
                        >
                          {zipping ? 'Packing...' : 'Download all ZIP'}
                        </Button>
                      </div>
                    </div>
                    <div className="no-print">
                      <FileSearchBar
                        search={search}
                        onSearchChange={setSearch}
                        filter={filter}
                        onFilterChange={setFilter}
                        totalCount={files.length}
                        filteredCount={filteredFiles.length}
                      />
                    </div>
                    {filteredFiles.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        {filteredFiles.map((file) => (
                          <BoardFileCard
                            key={file.id}
                            file={file}
                            onDeleted={(id) => {
                              setFiles((prev) => prev.filter((f) => f.id !== id))
                              notify.success('File deleted')
                            }}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-12 text-gray-400 border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-xl">
                        <p className="text-sm">No files match your search.</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* ✅ Whiteboard Container: Bulletproof Page Scroll + Floating Exit Button */
              <div
                ref={canvasContainerRef}
                className={cn(
                  'rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 animate-fade-in relative z-0',
                  isCanvasFullscreen
                    ? 'fixed inset-0 z-50 h-screen w-screen rounded-none border-0'
                    : 'h-150 md:h-175'
                )}
              >
                {/* ✅ Floating Exit Button */}
                {isCanvasFullscreen && (
                  <div className="absolute top-4 right-4 z-50 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsCanvasFullscreen(false)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gray-900/95 hover:bg-gray-900 text-white text-xs sm:text-sm font-bold shadow-2xl border border-white/20 backdrop-blur-md transition-all cursor-pointer active:scale-95"
                    >
                      <Minimize2 className="size-4 text-emerald-400" />
                      <span>Exit Fullscreen / Default View</span>
                    </button>
                  </div>
                )}

                <Excalidraw
                  initialData={parsedCanvasData}
                  onChange={handleCanvasChange}
                  theme={document.documentElement.classList.contains('dark') ? 'dark' : 'light'}
                />
              </div>
            )}

            {/* Footer info */}
            <div className="pt-4 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400 dark:text-gray-500 no-print">
              <span>Board ID: {board.slug}</span>
              <span>Created {formatDateTime(board.created_at)}</span>
            </div>

            <div className="hidden print:block mt-12 pt-8 border-t border-gray-300">
              <div className="text-center">
                <h2 className="text-2xl font-bold text-gray-900 mb-2">CloudForShare</h2>
                <p className="text-sm font-medium text-gray-700 mb-4">irfanzsolutions@gmail.com</p>
                <div className="text-xs text-gray-500 space-y-1">
                  <p>Prepared by Irfanz Solutions</p>
                  <p>© {new Date().getFullYear()} Irfanz Solutions. All rights reserved.</p>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </>
  )
}