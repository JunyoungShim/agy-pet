export namespace main {
	
	export class EffectiveState {
	    state: string;
	    detail: string;
	    lastTool: string;
	    summary?: string;
	    activeCount: number;
	    updatedAt: number;
	
	    static createFrom(source: any = {}) {
	        return new EffectiveState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.state = source["state"];
	        this.detail = source["detail"];
	        this.lastTool = source["lastTool"];
	        this.summary = source["summary"];
	        this.activeCount = source["activeCount"];
	        this.updatedAt = source["updatedAt"];
	    }
	}
	export class ToolStat {
	    name: string;
	    count: number;
	
	    static createFrom(source: any = {}) {
	        return new ToolStat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.count = source["count"];
	    }
	}
	export class PeriodStats {
	    turns: number;
	    toolCalls: number;
	    errors: number;
	    sessions: number;
	    activeMinutes: number;
	
	    static createFrom(source: any = {}) {
	        return new PeriodStats(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.turns = source["turns"];
	        this.toolCalls = source["toolCalls"];
	        this.errors = source["errors"];
	        this.sessions = source["sessions"];
	        this.activeMinutes = source["activeMinutes"];
	    }
	}
	export class LocalStatsResult {
	    date: string;
	    today: PeriodStats;
	    week: PeriodStats;
	    activeConversations: number;
	    topTools: ToolStat[];
	    updatedAt: number;
	
	    static createFrom(source: any = {}) {
	        return new LocalStatsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.date = source["date"];
	        this.today = this.convertValues(source["today"], PeriodStats);
	        this.week = this.convertValues(source["week"], PeriodStats);
	        this.activeConversations = source["activeConversations"];
	        this.topTools = this.convertValues(source["topTools"], ToolStat);
	        this.updatedAt = source["updatedAt"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class Position {
	    x: number;
	    y: number;
	
	    static createFrom(source: any = {}) {
	        return new Position(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.x = source["x"];
	        this.y = source["y"];
	    }
	}
	export class PetConfig {
	    petId: string;
	    visible: boolean;
	    autoLaunch: boolean;
	    alwaysOnTop: boolean;
	    scale: number;
	    showBubble: boolean;
	    followCursor: boolean;
	    petPickerCollapsed: boolean;
	    language: string;
	    sleepAfterSec: number;
	    position: Position;
	
	    static createFrom(source: any = {}) {
	        return new PetConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.petId = source["petId"];
	        this.visible = source["visible"];
	        this.autoLaunch = source["autoLaunch"];
	        this.alwaysOnTop = source["alwaysOnTop"];
	        this.scale = source["scale"];
	        this.showBubble = source["showBubble"];
	        this.followCursor = source["followCursor"];
	        this.petPickerCollapsed = source["petPickerCollapsed"];
	        this.language = source["language"];
	        this.sleepAfterSec = source["sleepAfterSec"];
	        this.position = this.convertValues(source["position"], Position);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SpriteStateSpec {
	    sprite: string;
	    frames: number;
	    fps: number;
	    dataUrl?: string;
	
	    static createFrom(source: any = {}) {
	        return new SpriteStateSpec(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sprite = source["sprite"];
	        this.frames = source["frames"];
	        this.fps = source["fps"];
	        this.dataUrl = source["dataUrl"];
	    }
	}
	export class PetManifest {
	    id: string;
	    name: string;
	    mode: string;
	    frameWidth: number;
	    frameHeight: number;
	    image?: string;
	    imageUrl?: string;
	    states?: {[key: string]: SpriteStateSpec};
	    idleMotions?: string[];
	    source: string;
	
	    static createFrom(source: any = {}) {
	        return new PetManifest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.mode = source["mode"];
	        this.frameWidth = source["frameWidth"];
	        this.frameHeight = source["frameHeight"];
	        this.image = source["image"];
	        this.imageUrl = source["imageUrl"];
	        this.states = this.convertValues(source["states"], SpriteStateSpec, true);
	        this.idleMotions = source["idleMotions"];
	        this.source = source["source"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PetSummary {
	    id: string;
	    name: string;
	    mode: string;
	    source: string;
	    thumbUrl?: string;
	    thumbFrames: number;
	
	    static createFrom(source: any = {}) {
	        return new PetSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.mode = source["mode"];
	        this.source = source["source"];
	        this.thumbUrl = source["thumbUrl"];
	        this.thumbFrames = source["thumbFrames"];
	    }
	}
	
	export class Snapshot {
	    effective: EffectiveState;
	    config: PetConfig;
	    activePet?: PetManifest;
	    pets: PetSummary[];
	
	    static createFrom(source: any = {}) {
	        return new Snapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.effective = this.convertValues(source["effective"], EffectiveState);
	        this.config = this.convertValues(source["config"], PetConfig);
	        this.activePet = this.convertValues(source["activePet"], PetManifest);
	        this.pets = this.convertValues(source["pets"], PetSummary);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	

}

