import { EnvManagerError } from '../errors';
import type { CommandContext } from '../project';
import { deleteProject } from '../store';
import { storageLabel } from '../storage';

export async function rmCommand(ctx: CommandContext): Promise<void> {
	if (!(await deleteProject(ctx.project))) {
		throw new EnvManagerError(`Project "${ctx.project}" not found in ${storageLabel()}`);
	}
	console.log(`Deleted ${ctx.project} from ${storageLabel()}. Local files were left unchanged.`);
}
