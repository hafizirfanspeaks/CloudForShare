import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import {
  Sparkles,
  Lock,
  Clock,
  Eye,
  EyeOff,
  ArrowLeft,
  Check,
  X,
  Loader2,
  Wand2,
  GraduationCap,
} from 'lucide-react'
import SEO from '@/components/seo/SEO'
import Button from '@/components/common/Button'
import Input from '@/components/common/Input'
import { createBoard, isSlugAvailable } from '@/lib/supabase/board'
import { EXPIRY_OPTIONS } from '@/lib/constants'
import { notify } from '@/lib/toast'
import { isValidSlug } from '@/lib/utils/validators'
import { cn } from '@/lib/utils/cn'

export default function NewBoard() {
  const navigate = useNavigate()

  const [customSlug, setCustomSlug] = useState('')
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null)
  const [checkingSlug, setCheckingSlug] = useState(false)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [expiresInHours, setExpiresInHours] = useState(0)
  const [loading, setLoading] = useState(false)

  // Check slug availability (debounced)
  useEffect(() => {
    if (!customSlug) {
      setSlugAvailable(null)
      return
    }

    if (!isValidSlug(customSlug)) {
      setSlugAvailable(null)
      return
    }

    setCheckingSlug(true)
    const timer = setTimeout(async () => {
      const available = await isSlugAvailable(customSlug)
      setSlugAvailable(available)
      setCheckingSlug(false)
    }, 500)

    return () => clearTimeout(timer)
  }, [customSlug])

  const handleCreate = async () => {
    if (customSlug && !isValidSlug(customSlug)) {
      notify.error('Invalid ID', 'Use 3-50 letters, numbers, or dashes')
      return
    }

    if (customSlug && slugAvailable === false) {
      notify.error('ID taken', 'This Class ID is already in use. Try another.')
      return
    }

    setLoading(true)

    const { board, error } = await createBoard({
      slug: customSlug || undefined,
      password: password || undefined,
      expiresInHours,
    })

    if (error || !board) {
      notify.error('Failed to create class', error || undefined)
      setLoading(false)
      return
    }

    notify.custom(
      <div className="flex items-start gap-3">
        <div className="size-8 rounded-full bg-green-100 dark:bg-green-900/50 flex items-center justify-center shrink-0">
          <Check className="size-4 text-green-600 dark:text-green-400" />
        </div>
        <div>
          <p className="font-bold text-gray-900 dark:text-white">Class Created Successfully!</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            You are now inside class <strong className="text-brand-600 dark:text-brand-400">{board.slug}</strong>
          </p>
        </div>
      </div>
    )

    navigate(`/b/${board.slug}`, { replace: true })
  }

  return (
    <>
      <SEO
        title="Create New Class Board"
        description="Create a new live board with custom options."
        url="/new"
        noindex
      />

      {/* ✅ min-h-screen hata diya taake upar se space khatam ho */}
      <div className="bg-gray-50 dark:bg-gray-950 relative overflow-hidden pb-12">
        
        {/* Decorative Blur Blobs */}
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-brand-500/10 dark:bg-brand-500/5 rounded-full blur-3xl -z-10" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-purple-500/10 dark:bg-purple-500/5 rounded-full blur-3xl -z-10" />

        {/* ✅ Top padding bilkul kam kar di hai (py-4) */}
        <div className="container-custom py-4 md:py-8 relative z-10">
          <div className="max-w-xl mx-auto">
            
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors mb-4 cursor-pointer"
            >
              <ArrowLeft className="size-4" />
              Back to Home
            </Link>

            {/* ✅ Compact Title Area */}
            <div className="text-center mb-5">
              <div className="inline-flex items-center justify-center size-12 rounded-2xl bg-linear-to-br from-brand-500 to-purple-600 shadow-lg shadow-brand-500/20 mb-3">
                <Wand2 className="size-6 text-white" />
              </div>
              <h1 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-1.5 tracking-tight">
                Create a New Class
              </h1>
              <p className="text-gray-500 dark:text-gray-400 text-sm">
                Set a unique Class ID for your students, or leave it empty to generate a random one.
              </p>
            </div>

            {/* Premium Glass Card */}
            <div className="rounded-2xl bg-white/70 dark:bg-gray-900/70 backdrop-blur-xl border border-gray-200/50 dark:border-gray-800/50 shadow-xl p-5 md:p-6">
              
              {/* Space-y kam kiya hai taake form chhota lage */}
              <div className="space-y-4">
                
                {/* Class ID Input */}
                <div>
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white mb-1.5">
                    <GraduationCap className="size-4 text-brand-500" />
                    Class ID (Custom Link)
                  </label>
                  <div className="relative group">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-gray-400 dark:text-gray-500 font-mono pointer-events-none">
                      /b/
                    </span>
                    <input
                      type="text"
                      value={customSlug}
                      onChange={(e) =>
                        setCustomSlug(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9-]/g, '')
                            .slice(0, 50)
                        )
                      }
                      placeholder="e.g. math101"
                      className={cn(
                        'w-full h-11 rounded-xl border-2 bg-white/50 dark:bg-gray-900/50 pl-11 pr-10 text-base font-mono font-medium transition-all duration-300',
                        'text-gray-900 dark:text-white',
                        'placeholder:text-gray-300 dark:placeholder:text-gray-600 placeholder:font-sans placeholder:text-sm',
                        'focus:outline-none focus:ring-4',
                        slugAvailable === false
                          ? 'border-red-300 dark:border-red-800 focus:border-red-500 focus:ring-red-500/20'
                          : slugAvailable === true
                            ? 'border-green-300 dark:border-green-800 focus:border-green-500 focus:ring-green-500/20'
                            : 'border-gray-200 dark:border-gray-700 focus:border-brand-500 focus:ring-brand-500/20 group-hover:border-gray-300 dark:group-hover:border-gray-600'
                      )}
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2">
                      {checkingSlug && <Loader2 className="size-4 text-gray-400 animate-spin" />}
                      {!checkingSlug && slugAvailable === true && <Check className="size-4 text-green-500" />}
                      {!checkingSlug && slugAvailable === false && <X className="size-4 text-red-500" />}
                    </div>
                  </div>
                  
                  <div className="mt-1.5 h-4">
                    {customSlug && !isValidSlug(customSlug) ? (
                      <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">Use 3-50 chars (letters, numbers, dashes)</p>
                    ) : customSlug && slugAvailable === true ? (
                      <p className="text-[11px] font-medium text-green-600 dark:text-green-400">Available! Students will join using ID: {customSlug}</p>
                    ) : customSlug && slugAvailable === false ? (
                      <p className="text-[11px] font-medium text-red-600 dark:text-red-400">This ID is already taken. Try another.</p>
                    ) : (
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">Students will type this ID to join your class.</p>
                    )}
                  </div>
                </div>

                {/* Password */}
                <div>
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white mb-1.5">
                    <Lock className="size-4 text-gray-500" />
                    Password <span className="text-gray-400 font-normal">(optional)</span>
                  </label>
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Leave empty for public class"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    leftIcon={<Lock className="size-4" />}
                    className="h-11 text-sm" // Input height chhoti ki
                    rightIcon={
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 cursor-pointer"
                        tabIndex={-1}
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    }
                  />
                </div>

                {/* Expiry */}
                <div>
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white mb-1.5">
                    <Clock className="size-4 text-gray-500" />
                    Expires in <span className="text-gray-400 font-normal">(optional)</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {EXPIRY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setExpiresInHours(opt.value)}
                        className={cn(
                          'px-3 py-1.5 text-xs font-bold rounded-lg border-2 transition-all cursor-pointer active:scale-95',
                          expiresInHours === opt.value
                            ? 'bg-brand-50 text-brand-700 border-brand-500 dark:bg-brand-900/30 dark:text-brand-300 dark:border-brand-600'
                            : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 dark:bg-gray-900 dark:text-gray-400 dark:border-gray-800 dark:hover:border-gray-700'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Submit Button */}
                <div className="pt-2">
                  <Button
                    onClick={handleCreate}
                    loading={loading}
                    fullWidth
                    size="lg"
                    className="h-11 rounded-xl text-base font-bold bg-linear-to-r from-brand-600 to-purple-600 hover:from-brand-700 hover:to-purple-700 shadow-lg shadow-brand-500/20 hover:shadow-brand-500/40 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
                    leftIcon={!loading ? <Sparkles className="size-4" /> : undefined}
                    disabled={!!customSlug && (!isValidSlug(customSlug) || slugAvailable !== true)}
                  >
                    {loading ? 'Creating Class...' : 'Create Class'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}