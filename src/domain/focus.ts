export interface FocusTopic {
  id: string;
  title: string;
}

export interface FocusTask {
  id: string;
  text: string;
}

export interface UnfinishedWorkGroup {
  topic: FocusTopic;
  tasks: FocusTask[];
}

export interface Focus {
  activeTopic: (FocusTopic & { nextTask: FocusTask | null }) | null;
  unfinishedWork: UnfinishedWorkGroup[];
}
