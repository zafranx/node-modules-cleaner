"use client";

import { useEffect, useState } from "react";
import type { ScanSnapshot } from "@/lib/scan";
import type { DeleteSnapshot } from "@/lib/delete";
import axios from "axios";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress"; // Update the path to the correct location
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import Shimmer from "@/components/ui/Shimmer";

export default function Home() {
  const [nodeModulesPaths, setNodeModulesPaths] = useState<string[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanError, setScanError] = useState("");
  const [scanInfo, setScanInfo] = useState<ScanSnapshot | null>(null);
  const [scanVersion, setScanVersion] = useState(0);
  const [visibleCount, setVisibleCount] = useState(100);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [deleteError, setDeleteError] = useState("");
  const [deleteStatus, setDeleteStatus] = useState("");
  const [deleteJobId, setDeleteJobId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    setScanError("");
    setNodeModulesPaths([]);
    setScanInfo(null);
    setVisibleCount(100);
    const poll = async (refresh: boolean) => {
      try {
        const { data } = await axios.get<ScanSnapshot>(refresh ? "/api/scan?refresh=1" : "/api/scan", {
          signal: controller.signal, timeout: 10_000,
        });
        if (controller.signal.aborted) return;
        setNodeModulesPaths(data.results);
        setScanInfo(data);
        if (data.status === "running") timer = setTimeout(() => void poll(false), 500);
        else setLoading(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        setScanError(axios.isAxiosError(error) && error.response?.data?.error
          ? error.response.data.error : "Scan request failed. Please retry.");
        setLoading(false);
      }
    };
    void poll(scanVersion > 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [scanVersion]);

  // Toggle selection for a given path
  const handleSelect = (path: string) => {
    setSelectedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  };

  // // Open folder in File Explorer
  // const handleRevealInExplorer = (path) => {
  //   window.open(`file://${path.replace(/\\/g, "/")}`, "_blank");
  // };

  const handleRevealInExplorer = async (folderPath: string) => {
    try {
      await axios.post("/api/reveal", { folderPath });
    } catch (error) {
      console.error("Error opening folder:", error);
    }
  };

  // Handle deletion with progress bar
  const handleDelete = async () => {
    if (deleting || (!deleteJobId && selectedPaths.length === 0)) return;
    setDeleting(true);
    setDeleteError("");
    if (!deleteJobId) { setProgress(0); setDeleteStatus("Starting deletion…"); }
    try {
      let job: DeleteSnapshot = deleteJobId
        ? (await axios.get<DeleteSnapshot>(`/api/delete?id=${deleteJobId}`, { timeout: 10_000 })).data
        : (await axios.post<DeleteSnapshot>("/api/delete", { paths: selectedPaths }, { timeout: 10_000 })).data;
      setDeleteJobId(job.id);
      while (true) {
        setProgress(job.completed / job.total * 100);
        setDeleteStatus(`${job.completed} of ${job.total} folders processed`);
        if (job.status === "complete") break;
        await new Promise((resolve) => setTimeout(resolve, 500));
        job = (await axios.get<DeleteSnapshot>(`/api/delete?id=${job.id}`, { timeout: 10_000 })).data;
      }
      const failures = job.results.filter((result) => !result.deleted);
      setSelectedPaths(failures.map((result) => result.path));
      setDeleteJobId(null);
      setScanVersion((version) => version + 1);
      if (failures.length) {
        setDeleteError(failures.map((result) => `${result.path}: ${result.error}`).join("\n"));
      } else setDeleteDialogOpen(false);
    } catch (error) {
      setDeleteError(axios.isAxiosError(error) && error.response?.data?.error
        ? error.response.data.error : "Could not retrieve deletion status. Deletion may still be running. Check status before retrying.");
      if (axios.isAxiosError(error) && error.response?.status === 404) setDeleteJobId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4">
      <h1 className="text-2xl font-bold text-center mb-4">
        Node Modules Cleaner
      </h1>

      <div className="flex items-center justify-between gap-4 mb-4">
        <p role="status">
          {loading ? `Scanning… ${scanInfo?.directoriesScanned ?? 0} folders checked, ${nodeModulesPaths.length} found`
            : `${nodeModulesPaths.length} node_modules folders found${scanInfo ? ` in ${(scanInfo.durationMs / 1000).toFixed(2)}s` : ""}`}
          {!!scanInfo?.skippedDirectories && ` (${scanInfo.skippedDirectories} unreadable folders skipped)`}
        </p>
        <Button variant="outline" disabled={loading || deleting} onClick={() => {
          setSelectedPaths([]);
          setScanVersion((version) => version + 1);
        }}>Rescan</Button>
      </div>
      {scanError && <p role="alert" className="text-red-600 mb-4">{scanError}</p>}
      {loading && nodeModulesPaths.length === 0 ? (
        <Shimmer />
      ) : (
        <div className="space-y-4">
          {nodeModulesPaths.slice(0, visibleCount).map((path) => (
            <Card key={path} className="flex justify-between items-center p-4">
              <div className="flex items-center space-x-3">
                <Checkbox
                  checked={selectedPaths.includes(path)}
                  disabled={loading || deleting}
                  onCheckedChange={() => handleSelect(path)}
                />
                <p className="truncate w-160">{path}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleRevealInExplorer(path)}
                >
                  Reveal in Explorer
                </Button>
              </div>
            </Card>
          ))}
          {nodeModulesPaths.length > visibleCount && <Button variant="outline" onClick={() => setVisibleCount((count) => count + 100)}>Show more</Button>}

          {selectedPaths.length > 0 && (
            <Button
              variant="destructive"
              onClick={() => setDeleteDialogOpen(true)}
              className="fixed bottom-4 right-4"
            >
              Delete Node Modules
            </Button>
          )}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={(open) => { if (!deleting) setDeleteDialogOpen(open); }}>
        <DialogContent>
          <DialogTitle>Confirm Deletion</DialogTitle>
          <p>Are you sure you want to delete the selected node_modules?</p>

          {deleteStatus && <p role="status">{deleteStatus}</p>}
          {(deleting || deleteJobId) && <Progress value={progress} />}
          {deleteError && <p role="alert" className="text-red-600 whitespace-pre-wrap max-h-48 overflow-auto">{deleteError}</p>}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting || (!deleteJobId && (loading || selectedPaths.length === 0))}
            >
              {deleting ? "Deleting..." : deleteJobId ? "Check status" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
