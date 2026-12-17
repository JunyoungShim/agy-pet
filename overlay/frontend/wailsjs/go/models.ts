export namespace main {
	
	export class EffectiveState {
	    state: string;
	    detail: string;
	    lastTool: string;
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
	        this.activeCount = source["activeCount"];
	        this.updatedAt = source["updatedAt"];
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
	
	export class UsageLimit {
	    label: string;
	    remainingPercent: number;
	    resetText: string;
	
	    static createFrom(source: any = {}) {
	        return new UsageLimit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.label = source["label"];
	        this.remainingPercent = source["remainingPercent"];
	        this.resetText = source["resetText"];
	    }
	}
	export class UsageGroup {
	    name: string;
	    limits: UsageLimit[];
	
	    static createFrom(source: any = {}) {
	        return new UsageGroup(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.limits = this.convertValues(source["limits"], UsageLimit);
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
	
	export class UsageResult {
	    available: boolean;
	    message?: string;
	    groups?: UsageGroup[];
	    rawText?: string;
	    fetchedAt: number;
	
	    static createFrom(source: any = {}) {
	        return new UsageResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.available = source["available"];
	        this.message = source["message"];
	        this.groups = this.convertValues(source["groups"], UsageGroup);
	        this.rawText = source["rawText"];
	        this.fetchedAt = source["fetchedAt"];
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

