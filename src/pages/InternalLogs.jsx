import RecordAttachments from '@/components/internal/RecordAttachments';
import { OBR_CATEGORIES, matchesProgram, initialProgram } from '@/lib/modalities';
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { motion } from 'framer-motion';
import { Plus, Edit2, Trash2, Eye, Filter, BookOpen, Calendar, Users, Lock } from 'lucide-react';
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import ProtectedRoute, { canEdit as userCanEdit, isAdmin } from '@/components/internal/ProtectedRoute';
import InternalPageLayout from '@/components/internal/InternalPageLayout';
import DailyLogForm from '@/components/internal/DailyLogForm';
import LoadingSpinner from '@/components/common/LoadingSpinner';
import Badge from '@/components/common/Badge';
import { formatPortalDate as format } from '@/lib/formRecovery';
import { ptBR } from 'date-fns/locale';

function InternalLogsContent({ user }) {
  const [showForm, setShowForm] = useState(false);
  const [editingLog, setEditingLog] = useState(null);
  const [viewingLog, setViewingLog] = useState(null);
  const [filterProgram, setFilterProgram] = useState(() => initialProgram(window.location.search));
  const queryClient = useQueryClient();

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['daily-logs'],
    queryFn: () => base44.entities.DailyLog.list('-date'),
  });

  const deleteLog = useMutation({
    mutationFn: (id) => base44.entities.DailyLog.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['daily-logs'] });
      toast.success('Log excluído!');
    }
  });

  const activeLogs = logs.filter(l => !l.season_tag);
  const filteredLogs = filterProgram === 'all' 
    ? activeLogs 
    : activeLogs.filter(l => matchesProgram(l.program, filterProgram));

  // Verificar permissões baseadas em member_role
  const canCreate = userCanEdit(user);
  
  const canEditLog = (log) => {
    if (!userCanEdit(user)) return false;
    return isAdmin(user) || log.user_id === user.id;
  };

  const canDeleteLog = (log) => {
    return isAdmin(user);
  };

  return (
    <InternalPageLayout user={user} currentPage="InternalLogs" title="Logs Diários">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold flex items-center gap-2">
              <BookOpen className="w-6 h-6 text-[#E10600]" />
              Logs Diários
            </h2>
            <p className="text-[#B8BDC7] text-sm mt-1">Registre as atividades diárias da equipe</p>
          </div>
          {canCreate ? (
            <Button onClick={() => setShowForm(true)} className="bg-[#E10600] hover:bg-[#E10600]/90">
              <Plus className="w-4 h-4 mr-2" />
              Novo Log
            </Button>
          ) : (
            <Button disabled className="bg-[#1F222B] text-[#B8BDC7] cursor-not-allowed">
              <Lock className="w-4 h-4 mr-2" />
              Apenas Visualização
            </Button>
          )}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <Filter className="w-4 h-4 text-[#B8BDC7]" />
          <Tabs value={filterProgram.startsWith('OBR') ? 'OBR' : filterProgram} onValueChange={setFilterProgram}>
            <TabsList className="bg-[#111217] border border-[#1F222B] h-auto flex-wrap">
              <TabsTrigger value="all" className="data-[state=active]:bg-[#E10600]">Todos</TabsTrigger>
              <TabsTrigger value="FRC" className="data-[state=active]:bg-red-500">FRC</TabsTrigger>
              <TabsTrigger value="FTC" className="data-[state=active]:bg-orange-500">FTC</TabsTrigger>
              <TabsTrigger value="FLL" className="data-[state=active]:bg-yellow-500 data-[state=active]:text-black">FLL</TabsTrigger>
              <TabsTrigger value="OBR" className="data-[state=active]:bg-blue-500">OBR</TabsTrigger>
            </TabsList>
          </Tabs>
          {filterProgram.startsWith('OBR') && <label className="block text-sm mt-3">Subcategoria OBR<select value={filterProgram} onChange={e => setFilterProgram(e.target.value)} className="block w-full mt-2 p-3 bg-[#111217] border border-[#1F222B] rounded-lg"><option value="OBR">Todas as subcategorias OBR</option>{OBR_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>}
        </div>

        {/* Logs List */}
        {isLoading ? (
          <LoadingSpinner />
        ) : filteredLogs.length === 0 ? (
          <div className="bg-[#111217] border border-[#1F222B] rounded-xl p-12 text-center">
            <BookOpen className="w-12 h-12 text-[#1F222B] mx-auto mb-4" />
            <p className="text-[#B8BDC7]">Nenhum log encontrado.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredLogs.map((log, index) => (
              <motion.div
                key={log.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="bg-[#111217] border border-[#1F222B] rounded-xl p-6 hover:border-[#E10600]/30 transition-colors"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0 break-words">
                    <div className="flex flex-wrap items-center gap-2 mb-3">
                      <Badge variant={log.program?.toLowerCase()}>{log.program}</Badge>
                      <Badge>{log.log_type}</Badge>
                      <span className="flex items-center gap-1 text-sm text-[#B8BDC7]">
                        <Calendar className="w-4 h-4" />
                        {format(new Date(log.date + 'T12:00:00'), "d 'de' MMMM, yyyy", { locale: ptBR })}
                      </span>
                    </div>
                    {log.activity_objective && <p className="text-[#B8BDC7] mb-2 line-clamp-2"><span className="font-medium text-white">Objetivo: </span>{log.activity_objective}</p>}
                    <p className="text-[#F5F7FA] mb-2 line-clamp-2">{log.what_was_done}</p>
                    {log.participants?.length > 0 && (
                      <div className="flex items-center gap-2 text-sm text-[#B8BDC7]">
                        <Users className="w-4 h-4" />
                        {log.participants.slice(0, 3).join(', ')}
                        {log.participants.length > 3 && ` +${log.participants.length - 3}`}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setViewingLog(log)}
                      className="text-[#B8BDC7] hover:text-[#F5F7FA]"
                    >
                      <Eye className="w-4 h-4" />
                    </Button>
                    {canEditLog(log) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setEditingLog(log)}
                        className="text-[#B8BDC7] hover:text-[#F5F7FA]"
                      >
                        <Edit2 className="w-4 h-4" />
                      </Button>
                    )}
                    {canDeleteLog(log) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => deleteLog.mutate(log.id)}
                        className="text-[#B8BDC7] hover:text-[#E10600]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}

        {/* Create/Edit Dialog */}
        <Dialog open={showForm || !!editingLog} onOpenChange={() => { setShowForm(false); setEditingLog(null); }}>
          <DialogContent className="bg-[#111217] border-[#1F222B] max-w-4xl max-h-[85dvh] w-[calc(100%-1rem)] overflow-x-hidden overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingLog ? 'Editar Log' : 'Novo Log Diário'}</DialogTitle>
            </DialogHeader>
            <DailyLogForm initialProgram={filterProgram} 
              log={editingLog} 
              onClose={() => { setShowForm(false); setEditingLog(null); }}
            />
          </DialogContent>
        </Dialog>

        {/* View Dialog */}
        <Dialog open={!!viewingLog} onOpenChange={() => setViewingLog(null)}>
          <DialogContent className="bg-[#111217] border-[#1F222B] max-w-3xl max-h-[85dvh] w-[calc(100%-1rem)] overflow-x-hidden overflow-y-auto">
            {viewingLog && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-2 mb-2">
                    <Badge variant={viewingLog.program?.toLowerCase()}>{viewingLog.program}</Badge>
                    <Badge>{viewingLog.log_type}</Badge>
                  </div>
                  <DialogTitle>
                    {format(new Date(viewingLog.date + 'T12:00:00'), "d 'de' MMMM, yyyy", { locale: ptBR })}
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-6 mt-4">
                  <RecordAttachments record={viewingLog} />
                  {viewingLog.activity_objective && (
                    <div>
                      <h4 className="font-medium text-[#E10600] mb-2">Objetivo da atividade</h4>
                      <p className="text-[#B8BDC7] whitespace-pre-wrap break-words">{viewingLog.activity_objective}</p>
                    </div>
                  )}
                  {viewingLog.participants?.length > 0 && (
                    <div>
                      <h4 className="font-medium text-[#E10600] mb-2">Participantes</h4>
                      <div className="flex flex-wrap gap-2">
                        {viewingLog.participants.map((p, i) => (
                          <span key={i} className="px-3 py-1 bg-[#1F222B] rounded-full text-sm">{p}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <h4 className="font-medium text-[#E10600] mb-2">O que foi feito</h4>
                    <p className="text-[#B8BDC7] whitespace-pre-wrap">{viewingLog.what_was_done}</p>
                  </div>
                  {viewingLog.decisions_made && (
                    <div>
                      <h4 className="font-medium text-[#E10600] mb-2">Decisões tomadas</h4>
                      <p className="text-[#B8BDC7] whitespace-pre-wrap">{viewingLog.decisions_made}</p>
                    </div>
                  )}
                  {viewingLog.problems_found && (
                    <div>
                      <h4 className="font-medium text-[#E10600] mb-2">Problemas encontrados</h4>
                      <p className="text-[#B8BDC7] whitespace-pre-wrap">{viewingLog.problems_found}</p>
                    </div>
                  )}
                  {viewingLog.solutions && (
                    <div>
                      <h4 className="font-medium text-[#E10600] mb-2">Soluções</h4>
                      <p className="text-[#B8BDC7] whitespace-pre-wrap">{viewingLog.solutions}</p>
                    </div>
                  )}
                  {viewingLog.next_steps && (
                    <div>
                      <h4 className="font-medium text-[#E10600] mb-2">Próximos passos</h4>
                      <p className="text-[#B8BDC7] whitespace-pre-wrap">{viewingLog.next_steps}</p>
                    </div>
                  )}
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </InternalPageLayout>
  );
}

export default function InternalLogs() {
  return (
    <ProtectedRoute requireApproved={true}>
      <InternalLogsContent />
    </ProtectedRoute>
  );
}
