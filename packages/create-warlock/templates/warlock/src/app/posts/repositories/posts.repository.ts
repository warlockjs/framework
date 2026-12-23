/** Reads and writes posts. */
import type { FilterRules } from "@warlock.js/core";
import { RepositoryManager } from "@warlock.js/core";
import { Post } from "../models/post/post.model";

export type PostFilter = {
  publicId?: string;
  authorId?: number;
};

class PostsRepository extends RepositoryManager<Post, PostFilter> {
  public source = Post;

  public filterBy: FilterRules = {
    publicId: "=",
    authorId: "=",
  };
}

export const postsRepository = new PostsRepository();
