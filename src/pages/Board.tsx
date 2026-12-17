import { useEffect, useState, useRef, useCallback, useMemo, type FormEvent } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import {
  Loader2, Copy, Check, Link as LinkIcon, Users, QrCode, Settings,
  Image as ImageIcon, Package, Printer, ImageDown, Trash2,
  Clipboard, GraduationCap, X, ArrowLeft, Plus, LogOut, PenTool, FileText,
  Maximize2, Minimize2, Sparkles, Hand, MousePointer2, Download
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
  const [showJoinBox, setShowJoinBox] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [zipping, setZipping] = useState(false)
  const [downloadingQR, setDownloadingQR] = useState(false)

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<FileFilter>('all')
  const [textCopied, setTextCopied] = useState(false)

  // Join Class State
  const [joinId, setJoinId] = useState('')
  const [joining, setJoining] = useState(false)

  // Whiteboard scroll & fullscreen controls
  const [pageScrollMode, setPageScrollMode] = useState(true)
  const [isCanvasFullscreen, setIsCanvasFullscreen] = useState(false)

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const canvasSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const textRef = useRef(text)
  const dragCounter = useRef(0)
  const boardRef = useRef<HTMLDivElement>(null)
  const canvasContainerRef = useRef<HTMLDivElement>(null)
  const qrBoxRef = useRef<HTMLDivElement>(null)

  textRef.current = text
  useBoardView(board?.id || null)

  const isClassBoard = Boolean(slug && !slug.startsWith('network-') && slug !== 'public')

  useEffect(() => {
    setJoining(false)
    setJoinId('')
    setShowJoinBox(false)
  }, [slug])

  useEffect(() => {
    if (!isCanvasFullscreen) return
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCanvasFullscreen(false)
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

  // Whiteboard Page Scroll Fix
  useEffect(() => {
    if (activeTab !== 'draw' || !pageScrollMode || isCanvasFullscreen) return
    const el = canvasContainerRef.current
    if (!el) return

    const handleWheelCapture = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      window.scrollBy({ top: e.deltaY, left: 0, behavior: 'auto' })
    }

    el.addEventListener('wheel', handleWheelCapture, { capture: true, passive: false })
    return () => el.removeEventListener('wheel', handleWheelCapture, { capture: true })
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
    setShowJoinBox(false)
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

  // Download QR Code as PNG image
  const handleDownloadQR = useCallback(async () => {
    if (!qrBoxRef.current || !board || downloadingQR) return
    setDownloadingQR(true)
    const toastId = notify.loading('Downloading QR code...')
    const { success, error } = await downloadElementAsImage(
      qrBoxRef.current,
      `class-qr-${board.slug}.png`,
      { backgroundColor: '#ffffff' }
    )
    notify.dismiss(toastId)
    setDownloadingQR(false)
    if (success) {
      notify.success('QR Code downloaded!', 'Students can scan or print this image')
    } else {
      notify.error('Failed to download QR', error || undefined)
    }
  }, [board, downloadingQR])

  useKeyboardShortcuts([
    { key: 'k', ctrl: true, handler: () => { const s = document.querySelector<HTMLInputElement>('input[placeholder*="Search files"]'); s?.focus(); s?.select(); } },
    { key: 'q', ctrl: true, handler: () => setShowQR((v) => !v) },
    { key: 'e', ctrl: true, shift: true, handler: () => setShowSettings(true) },
    { key: 'd', ctrl: true, shift: true, handler: () => handleDownloadZip() },
    { key: 'Escape', handler: () => { setShowQR(false); setShowJoinBox(false); setShowSettings(false); setIsCanvasFullscreen(false); } },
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

      {/* Click-away overlay for popovers */}
      {(showJoinBox || showQR) && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => {
            setShowJoinBox(false)
            setShowQR(false)
          }}
        />
      )}

      {/* ✅ Clean, Handcrafted Professional Workspace Layout */}
      <div className="w-full overflow-x-hidden scroll-smooth bg-slate-50/70 dark:bg-slate-950 min-h-[calc(100vh-64px)]">
        <div className="container-custom px-3 sm:px-4 md:px-6 py-3 md:py-6" ref={boardRef}>
          <div className="max-w-5xl mx-auto space-y-3">

            {/* ✅ 1. COMPACT PROFESSIONAL WORKSPACE HEADER */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="size-9 sm:size-10 rounded-xl bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
                  {isClassBoard ? <GraduationCap className="size-4.5 sm:size-5" /> : <Sparkles className="size-4.5 sm:size-5" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                      {isClassBoard ? 'Class Workspace' : 'CloudForShare Board'}
                    </h1>
                    {isClassBoard && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
                        {board.slug}
                      </span>
                    )}
                    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900 text-[10px] sm:text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <span className="size-1.5 rounded-full bg-emerald-500" />
                      Live
                    </div>
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {saving ? 'Saving changes...' : lastSaved ? 'All changes saved automatically' : 'Real-time collaborative workspace'}
                  </p>
                </div>
              </div>

              {/* Right Compact Actions */}
              <div className="flex items-center gap-1.5 sm:gap-2 no-print relative w-full sm:w-auto">

                {/* Clean Professional Join Class Button */}
                {!isClassBoard && (
                  <button
                    type="button"
                    onClick={() => setShowJoinBox((v) => !v)}
                    className={cn(
                      'relative z-40 flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer border shadow-xs whitespace-nowrap',
                      showJoinBox
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
                    )}
                  >
                    <GraduationCap className="size-3.5 sm:size-4" />
                    <span>Join Class</span>
                  </button>
                )}

                {isClassBoard && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleLeaveClass}
                    className="flex-1 sm:flex-initial bg-white dark:bg-slate-900 text-red-600 border-red-200 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/30 h-9 text-xs font-semibold"
                    leftIcon={<LogOut className="size-3.5" />}
                  >
                    Leave Class
                  </Button>
                )}

                <div className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] sm:text-xs font-medium text-slate-700 dark:text-slate-300 h-9 shrink-0">
                  <Users className="size-3.5 text-slate-400" />
                  <span>{files.length}</span>
                  <span className="hidden xs:inline sm:inline">files</span>
                </div>

                {/* Grouped Utility Icons: Save PNG, Print, Settings */}
                <div className="inline-flex items-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-0.5 h-9 shadow-xs shrink-0 ml-auto sm:ml-0">
                  <button
                    type="button"
                    onClick={handleCopyAsImage}
                    className="size-8 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                    title="Download board as PNG"
                  >
                    <ImageDown className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="size-8 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                    title="Print board"
                  >
                    <Printer className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="size-8 rounded-md inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                    title="Board Settings"
                  >
                    <Settings className="size-4" />
                  </button>
                </div>

                {/* Professional Join Class Popover Card (Mobile-safe) */}
                {showJoinBox && !isClassBoard && (
                  <div className="fixed inset-x-3 top-24 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-80 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl animate-fade-in space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="size-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 border border-blue-100 dark:border-blue-900">
                          <GraduationCap className="size-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Join a Live Class</h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">Enter Class ID to join session</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowJoinBox(false)}
                        className="size-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <X className="size-4" />
                      </button>
                    </div>

                    <form onSubmit={handleJoinClass} className="space-y-2.5">
                      <div className="relative">
                        <GraduationCap className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={joinId}
                          onChange={(e) => setJoinId(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                          placeholder="Enter Class ID (e.g. math-101)"
                          className="w-full h-10 pl-9 pr-8 text-sm bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                          autoFocus
                        />
                        {joinId && (
                          <button
                            type="button"
                            onClick={() => setJoinId('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 size-5 rounded flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>

                      <Button
                        type="submit"
                        size="md"
                        disabled={!joinId.trim() || joining}
                        loading={joining}
                        className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-xs"
                      >
                        Join Class
                      </Button>
                    </form>

                    <div className="relative flex items-center justify-center">
                      <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                      <span className="absolute px-2 bg-white dark:bg-slate-900 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        OR
                      </span>
                    </div>

                    <Link
                      to="/new"
                      onClick={() => setShowJoinBox(false)}
                      className="flex items-center justify-center gap-1.5 w-full h-9 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 transition-colors"
                    >
                      <Plus className="size-4" />
                      <span>Create New Class</span>
                    </Link>
                  </div>
                )}
              </div>
            </div>

            {/* ✅ 2. HERO WORKSPACE DOCK (Mobile-first: Full-width 50/50 Tabs + Clean Share Row) */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 shadow-xs no-print">

              {/* Mobile: grid-cols-2 | Desktop: inline-flex segmented */}
              <div className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 gap-1 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab('text')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap',
                    activeTab === 'text'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/70'
                  )}
                >
                  <FileText className="size-3.5 sm:size-4" />
                  <span>Text Board</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('draw')}
                  className={cn(
                    'flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap',
                    activeTab === 'draw'
                      ? 'bg-slate-900 dark:bg-violet-700 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/70'
                  )}
                >
                  <PenTool className="size-3.5 sm:size-4" />
                  <span>Whiteboard</span>
                </button>
              </div>

              {/* Right: Share Controls (Mobile: 50/50 full-width row) */}
              <div className="relative flex items-center gap-2 w-full sm:w-auto">
                <div className="hidden lg:flex items-center gap-1.5 h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 max-w-55">
                  <LinkIcon className="size-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="bg-transparent text-xs text-slate-600 dark:text-slate-300 font-mono focus:outline-none min-w-0 cursor-pointer truncate"
                  />
                </div>

                {/* QR Button */}
                <button
                  type="button"
                  onClick={() => setShowQR((v) => !v)}
                  className={cn(
                    'flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg font-semibold text-xs sm:text-sm transition-colors shrink-0 cursor-pointer border shadow-xs',
                    showQR
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                  )}
                  title="Show / Download QR code"
                >
                  <QrCode className="size-4" />
                  <span>QR</span>
                </button>

                {/* Copy Link Button */}
                <button
                  type="button"
                  onClick={handleCopy}
                  className={cn(
                    'flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-lg font-semibold text-xs sm:text-sm transition-colors shrink-0 cursor-pointer border shadow-xs whitespace-nowrap',
                    copied
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
                  )}
                >
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  <span>{copied ? 'Copied!' : 'Copy link'}</span>
                </button>

                {/* ✅ Professional QR Popover with DOWNLOAD QR PIC Option (Mobile-safe) */}
                {showQR && (
                  <div className="fixed inset-x-3 top-24 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl flex flex-col items-center animate-fade-in w-auto sm:w-72">
                    <div className="w-full flex items-center justify-between mb-2.5">
                      <div className="flex items-center gap-2">
                        <QrCode className="size-4 text-slate-800 dark:text-slate-200" />
                        <span className="text-sm font-bold text-slate-900 dark:text-white">Class QR Code</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowQR(false)}
                        className="size-7 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="size-4" />
                      </button>
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center mb-3">
                      Students scan this QR in class to join the live board
                    </p>

                    {/* Ref Box for downloading QR image cleanly */}
                    <div
                      ref={qrBoxRef}
                      className="p-3 bg-white rounded-xl border border-slate-200 shadow-xs flex flex-col items-center w-full max-w-60"
                    >
                      <QRCodeDisplay value={shareUrl} size={200} />
                      <span className="mt-2 text-[11px] font-mono text-slate-500 truncate max-w-full">
                        {board.slug}
                      </span>
                    </div>

                    {/* ✅ Download QR Pic Button */}
                    <button
                      type="button"
                      onClick={handleDownloadQR}
                      disabled={downloadingQR}
                      className="mt-3 w-full max-w-60 h-9 inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {downloadingQR ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Download className="size-4" />
                      )}
                      <span>{downloadingQR ? 'Downloading...' : 'Download QR Pic'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Whiteboard Secondary Controls Bar */}
            {activeTab === 'draw' && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 no-print">
                <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                  Wheel scrolls page • Ctrl + Wheel zooms canvas
                </span>
                <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setPageScrollMode((v) => !v)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold border transition-colors cursor-pointer',
                      pageScrollMode
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                    )}
                  >
                    {pageScrollMode ? <Hand className="size-3.5" /> : <MousePointer2 className="size-3.5" />}
                    {pageScrollMode ? 'Page Scroll: ON' : 'Zoom/Pan Mode'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCanvasFullscreen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
                  >
                    {isCanvasFullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                    {isCanvasFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  </button>
                </div>
              </div>
            )}

            {/* ✅ 3. MAIN WORKSPACE */}
            {activeTab === 'text' ? (
              <div className="space-y-3.5 animate-fade-in">
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/15 transition-all">
                  {/* Compact Single-Row Mobile Toolbar */}
                  <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 bg-slate-50/90 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 min-w-0">
                      <FileText className="size-3.5 sm:size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate">Editor</span>
                      <span className="text-slate-400 font-normal shrink-0">• {text.length}</span>
                      <span className="hidden lg:inline text-slate-400 font-normal">
                        • Drag & drop or Ctrl+V images
                      </span>
                    </div>

                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyText}
                        disabled={!text}
                        className={cn(
                          'inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-md text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer border',
                          textCopied
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50'
                        )}
                      >
                        {textCopied ? <Check className="size-3" /> : <Copy className="size-3" />}
                        <span>{textCopied ? 'Copied' : 'Copy'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePasteText}
                        className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-md text-[11px] sm:text-xs font-semibold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Clipboard className="size-3" />
                        <span>Paste</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleClearText}
                        disabled={!text}
                        className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-md text-[11px] sm:text-xs font-semibold bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-400 dark:border-red-900 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="size-3" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    value={text}
                    onChange={(e) => handleTextChange(e.target.value)}
                    placeholder="Start typing or paste anything here... it saves automatically."
                    className="w-full min-h-90 sm:min-h-105 max-h-[68vh] overflow-y-auto p-3.5 sm:p-5 md:p-6 text-sm sm:text-base text-slate-900 dark:text-white bg-transparent resize-y focus:outline-none font-mono leading-relaxed wrap-break-word whitespace-pre-wrap placeholder:text-slate-400"
                    spellCheck={false}
                  />
                </div>

                <div className="no-print">
                  <BoardUpload onFiles={handleFiles} uploading={uploading} />
                </div>

                {files.length > 0 && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        Shared files ({files.length})
                      </h3>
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
                    <FileSearchBar
                      search={search}
                      onSearchChange={setSearch}
                      filter={filter}
                      onFilterChange={setFilter}
                      totalCount={files.length}
                      filteredCount={filteredFiles.length}
                    />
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
                      <div className="text-center py-10 text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                        <p className="text-sm">No files match your search.</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div
                ref={canvasContainerRef}
                className={cn(
                  'rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-fade-in relative z-0 shadow-xs',
                  isCanvasFullscreen
                    ? 'fixed inset-0 z-50 h-screen w-screen rounded-none border-0'
                    : 'h-[62vh] min-h-105 sm:h-[65vh] sm:min-h-120'
                )}
              >
                {isCanvasFullscreen && (
                  <div className="absolute top-3 right-3 z-50">
                    <button
                      type="button"
                      onClick={() => setIsCanvasFullscreen(false)}
                      className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold shadow-lg border border-white/10 cursor-pointer"
                    >
                      <Minimize2 className="size-4 text-emerald-400" />
                      <span>Exit Fullscreen</span>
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

            {/* Footer */}
            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-400 dark:text-slate-500 no-print">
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