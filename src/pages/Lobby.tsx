import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { GraduationCap, ArrowRight, Plus, MonitorSmartphone } from 'lucide-react'
import SEO from '@/components/seo/SEO'
import Button from '@/components/common/Button'
import Card from '@/components/common/Card'
import Input from '@/components/common/Input'
import { notify } from '@/lib/toast'
import { ROUTES } from '@/lib/constants'

export default function Lobby() {
  const navigate = useNavigate()
  const [classId, setClassId] = useState('')

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault()
    if (!classId.trim()) {
      notify.error('Class ID required', 'Please enter a valid Class ID')
      return
    }
    // Class ID ko safe banayein (lowercase aur dashes)
    const cleanId = classId.trim().toLowerCase().replace(/\s+/g, '-')
    navigate(`/b/${cleanId}`)
  }

  const handleCreate = () => {
    // Random 6-letter Class ID generate karein
    const chars = 'abcdefghijkmnpqrstuvwxyz23456789'
    let result = ''
    for (let i = 0; i < 6; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    navigate(`/b/class-${result}`)
  }

  return (
    <>
      <SEO
        title="Join or Create a Class — CloudForShare"
        description="Enter your Class ID to join a live board, or create a new one to share files and text instantly."
        url={ROUTES.HOME}
      />

      <div className="min-h-[calc(100vh-200px)] flex items-center justify-center py-12 px-4">
        <div className="w-full max-w-md">
          
          <div className="text-center mb-8">
            <div className="size-20 rounded-3xl bg-linear-to-br from-brand-500 to-purple-600 flex items-center justify-center mx-auto mb-6 shadow-xl">
              <GraduationCap className="size-10 text-white" />
            </div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
              CloudForShare
            </h1>
            <p className="text-gray-500 dark:text-gray-400">
              Join your class or start a new live board
            </p>
          </div>

          <Card padding="lg" className="border border-gray-200 dark:border-gray-800 shadow-xl">
            <form onSubmit={handleJoin} className="space-y-5">
              
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Enter Class ID
                </label>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="e.g. math-101 or class-x7k2m9"
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    leftIcon={<MonitorSmartphone className="size-4" />}
                    className="text-lg font-mono uppercase"
                    autoFocus
                  />
                  <Button type="submit" size="lg" className="shrink-0" rightIcon={<ArrowRight className="size-4" />}>
                    Join
                  </Button>
                </div>
                <p className="mt-2 text-xs text-gray-500">
                  Ask your teacher for the Class ID to join the board.
                </p>
              </div>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-200 dark:border-gray-800" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-2 bg-white dark:bg-gray-900 text-gray-400">
                    OR
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                fullWidth
                size="lg"
                onClick={handleCreate}
                leftIcon={<Plus className="size-5" />}
              >
                Create New Class Board
              </Button>

            </form>
          </Card>

          <div className="mt-8 text-center">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Want to share files instantly without a class?{' '}
              <button
                onClick={() => navigate('/network')}
                className="font-medium text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
              >
                Open Public Network Board
              </button>
            </p>
          </div>

        </div>
      </div>
    </>
  )
}